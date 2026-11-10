"""Tone and sound generator for K'NEX Flow (similar to mBot / buzzer sound API)."""

from __future__ import annotations

import io
import math
import re
import struct
import wave
from typing import Any

# Standard 12-TET musical note frequencies (Hz) for octaves 1 to 8
_NOTE_OFFSETS: dict[str, int] = {
    "C": -9, "C#": -8, "DB": -8,
    "D": -7, "D#": -6, "EB": -6,
    "E": -5,
    "F": -4, "F#": -3, "GB": -3,
    "G": -2, "G#": -1, "AB": -1,
    "A": 0, "A#": 1, "BB": 1,
    "B": 2,
}

NOTE_FREQUENCIES: dict[str, float] = {
    "R": 0.0, "REST": 0.0, "SILENT": 0.0, "P": 0.0, "PAUSE": 0.0,
}

for _oct in range(1, 9):
    for _name, _semitone in _NOTE_OFFSETS.items():
        _offset = (_oct - 4) * 12 + _semitone
        _freq = round(440.0 * (2.0 ** (_offset / 12.0)), 2)
        NOTE_FREQUENCIES[f"{_name}{_oct}"] = _freq

# Standard musical beat names and their fractions of a 4/4 measure
BEAT_FRACTIONS: dict[str, float] = {
    "whole": 4.0,
    "half": 2.0,
    "quarter": 1.0,
    "eighth": 0.5,
    "sixteenth": 0.25,
    "thirtysecond": 0.125,
    "dotted_whole": 6.0,
    "dotted_half": 3.0,
    "dotted_quarter": 1.5,
    "dotted_eighth": 0.75,
}

# Popular RTTTL ringtone presets for robotics, celebrations, and sound cues
RTTTL_PRESETS: dict[str, str] = {
    "star_wars": "StarWars:d=4,o=5,b=45:32p,32f,32f,32f,8b.,8f.1,32d6,32c6,32b,8f.1,32d6,32c6,32b,8f.1,32d6,32c6,32d6,8c.6",
    "imperial_march": "Imperial:d=4,o=5,b=100:e,e,e,8c,16g,e,8c,16g,2e,b,b,b,8c6,16g,d#,8c,16g,2e",
    "tetris": "Tetris:d=4,o=5,b=160:e6,8b,8c6,8d6,16e6,16d6,8c6,8b,a,8a,8c6,e6,8d6,8c6,b,8b,8c6,d6,e6,c6,a,2a,8p",
    "mario": "Mario:d=4,o=5,b=100:16e6,16e6,32p,8e6,16c6,8e6,8g6,8p,8g,8p,8c6,16p,8g,16p,8e,16p,8a,8b,16a#,8a,16g.,16e6,16g6,8a6,16f6,8g6,8e6,16c6,16d6,8b",
    "pacman": "Pacman:d=4,o=5,b=112:32b4,32b,32f#,32d#,16b,32f#,16d#,32c,32c6,32g,32e,16c6,32g,16e,32b4,32b,32f#,32d#,16b,32f#,16d#,32d#,32e,32f,32f,32f#,32g,32g#,16a",
    "beethoven": "OdeToJoy:d=4,o=5,b=120:e,e,f,g,g,f,e,d,c,c,d,e,4e.,8d,2d,e,e,f,g,g,f,e,d,c,c,d,e,4d.,8c,2c",
    "fanfare": "Fanfare:d=4,o=5,b=140:16g,16g,16g,2c6,8g,8c6,2e6,8c6,8e6,2g6",
    "siren": "Siren:d=4,o=5,b=160:8c6,8g6,8c6,8g6,8c6,8g6,8c6,8g6",
    "charge": "Charge:d=4,o=5,b=140:16g,16c,16e,8g.,16e,2g",
    "oiia_oiia": "OiiaOiia:d=16,o=5,b=150:e,e,e,8f,8e,8d,8d,e,e,e,8f,4e,e,e,e,8f,8e,8d,8d,e,e,e,8f,4e",
    "lion_roar": "LionRoar:d=16,o=3,b=180:c,e,g,8b,4c4,8g,2c",
    "lion_fanfare": "LionFanfare:d=4,o=5,b=140:8c,8e,8g,2c6,8g,8c6,2e6,8d6,8c6,8d6,1c6",
    "zelda_secret": "ZeldaSecret:d=16,o=5,b=140:g,f#,d#,a4,g#4,e,g#,2c6",
    "megalovania": "Megalovania:d=16,o=4,b=130:d,d,d5,8a,8g#,8g,8f,d,f,g",
    "pink_panther": "PinkPanther:d=8,o=4,b=120:16d#,16e,16p,16f#,16g,16p,16d#,16e,16f#,16g,16c5,16b,16d#,16e,16b,2a#",
    "happy_birthday": "Birthday:d=4,o=4,b=125:8d,8d,e,d,g,2f#,8d,8d,e,d,a,2g,8d,8d,d5,b,g,f#,e,8c5,8c5,b,g,a,2g",
    "axel_f": "AxelF:d=16,o=4,b=125:f#,8a,f#,f#,b,f#,e,f#,8c#5,f#,f#,d5,c#5,a,f#,c#5,f#5,f#,e,e,c#,g#,2f#",
}


def parse_note_frequency(note_or_freq: str | int | float, default_octave: int = 4) -> float:
    """Parse a note name (e.g. 'C4', 'A4', 'F#5', 'R', 'P') or numeric frequency in Hz."""
    if isinstance(note_or_freq, (int, float)):
        freq = float(note_or_freq)
        if freq < 0 or freq > 20000:
            raise ValueError(f"Frequency must be between 0 and 20000 Hz, got {freq}.")
        return freq

    if isinstance(note_or_freq, str):
        key = note_or_freq.strip().upper()
        if key in NOTE_FREQUENCIES:
            return NOTE_FREQUENCIES[key]
        if key in ("R", "REST", "SILENT", "P", "PAUSE"):
            return 0.0

        # Try dynamic note match like C4, A#5, Eb3, or octave-less like C, F#
        match = re.match(r"^([A-G][#B]?)([1-8])?$", key)
        if match:
            base = match.group(1)
            octave = int(match.group(2)) if match.group(2) else default_octave
            if base in _NOTE_OFFSETS:
                offset = (octave - 4) * 12 + _NOTE_OFFSETS[base]
                return round(440.0 * (2.0 ** (offset / 12.0)), 2)

        try:
            return float(key)
        except ValueError as error:
            raise ValueError(f"Unknown note name or invalid frequency '{note_or_freq}'.") from error

    raise ValueError("Note must be a string name (e.g. 'A4') or a numeric frequency in Hz.")


_RTTTL_NOTE_RE = re.compile(r"^(?P<dur>\d+)?(?P<note>[a-gA-GpP])(?P<acc>[#b\-]?)(?P<tail>[.0-9]*)$")


def parse_rtttl(
    rtttl_or_preset: str,
    override_bpm: float | None = None,
) -> tuple[str, list[tuple[float, float, str]]]:
    """Parse a Nokia RTTTL ringtone string or preset name into playable notes.

    Args:
        rtttl_or_preset: Full RTTTL string or a preset name (e.g. 'star_wars', 'tetris',
                         'mario', 'pacman', 'imperial_march', 'beethoven', 'fanfare', 'siren').
        override_bpm: Optional tempo override (beats per minute).

    Returns:
        tuple of (title, list of (frequency_hz, duration_seconds, note_name))
    """
    cleaned_key = rtttl_or_preset.strip().lower().replace(" ", "_").replace("-", "_")
    rtttl_str = RTTTL_PRESETS.get(cleaned_key, rtttl_or_preset)

    parts = rtttl_str.strip().split(":")
    if len(parts) < 2:
        raise ValueError("Invalid RTTTL string: expected at least two colon-separated sections.")
    if len(parts) == 2:
        title = "Untitled"
        settings_str, notes_str = parts[0], parts[1]
    else:
        title = parts[0].strip()
        settings_str, notes_str = parts[1].strip(), ":".join(parts[2:]).strip()

    settings: dict[str, str] = {}
    for item in settings_str.split(","):
        if "=" in item:
            k, v = item.strip().split("=", 1)
            settings[k.strip().lower()] = v.strip()

    default_d = int(settings.get("d", 4))
    default_o = int(settings.get("o", 5))
    bpm = float(override_bpm if override_bpm is not None else settings.get("b", 120))
    if bpm <= 0:
        raise ValueError(f"BPM must be positive, got {bpm}.")

    # In RTTTL, whole note is 4 beats = 240 / bpm seconds
    whole_note_sec = 240.0 / bpm

    notes: list[tuple[float, float, str]] = []
    for token in notes_str.split(","):
        t = token.strip()
        if not t:
            continue
        m = _RTTTL_NOTE_RE.match(t)
        if not m:
            raise ValueError(f"Invalid RTTTL note token: '{t}'")
        dur_val = int(m.group("dur")) if m.group("dur") else default_d
        note_letter = m.group("note").upper()
        acc = m.group("acc")
        if acc == "-":
            acc = "B"
        tail = m.group("tail")
        dotted = "." in tail
        tail_digits = "".join(c for c in tail if c.isdigit())
        octave = int(tail_digits) if tail_digits else default_o

        dur_sec = whole_note_sec / float(dur_val)
        if dotted:
            dur_sec *= 1.5

        if note_letter == "P":
            freq = 0.0
            full_name = "P"
        else:
            full_name = f"{note_letter}{acc}{octave}"
            freq = parse_note_frequency(full_name, default_octave=octave)

        notes.append((freq, round(dur_sec, 4), full_name))

    return title, notes


def parse_melody_string(
    melody_str: str,
    bpm: float = 120.0,
    default_duration: str | float = "quarter",
    default_octave: int = 4,
) -> list[tuple[float, float, str]]:
    """Parse a compact melody DSL string into playable notes.

    Tokens are separated by whitespace, commas, or pipe bars '|' (which are ignored).
    Each token can be formatted as:
      - 'NOTE:DURATION' (e.g. 'C4:4', 'D#4:8', 'Bb3:16', 'A4:quarter', 'C5:0.5', 'R:4')
      - 'NOTE' (duration defaults to default_duration, e.g. 'C4', 'E4')
      - Rests: 'R:4', 'P:2', 'REST:quarter'
      - Dotted durations: '4.' (1.5 * quarter note), '8.' (1.5 * eighth note)
    
    Numeric duration values 1, 2, 4, 8, 16, 32 represent standard musical note fractions
    (1 = whole note, 2 = half note, 4 = quarter note, 8 = eighth note, etc.).
    Decimal numbers like 0.5 or 1.2 represent exact durations in seconds.

    Returns:
        list of (frequency_hz, duration_seconds, note_name)
    """
    tokens = [t.strip() for t in melody_str.replace("|", " ").replace(",", " ").split() if t.strip()]
    results: list[tuple[float, float, str]] = []
    beat_sec = 60.0 / bpm

    for tok in tokens:
        if ":" in tok:
            p_str, d_str = tok.split(":", 1)
        else:
            p_str, d_str = tok, str(default_duration)

        clean_p = p_str.strip().upper()
        if clean_p in ("R", "REST", "SILENT", "P", "PAUSE"):
            freq = 0.0
            name = "R"
        else:
            freq = parse_note_frequency(clean_p, default_octave=default_octave)
            # Normalize name with octave if missing
            m = re.match(r"^([A-G][#B]?)([1-8])?$", clean_p)
            if m and not m.group(2):
                name = f"{m.group(1)}{default_octave}"
            else:
                name = clean_p

        # Parse duration
        d_clean = d_str.strip().lower()
        if d_clean in BEAT_FRACTIONS:
            sec = BEAT_FRACTIONS[d_clean] * beat_sec
        elif re.match(r"^(1|2|4|8|16|32)\.?$", d_clean):
            dotted = d_clean.endswith(".")
            val = int(d_clean[:-1] if dotted else d_clean)
            sec = (4.0 / val) * beat_sec
            if dotted:
                sec *= 1.5
        else:
            sec = float(d_clean)

        results.append((freq, round(sec, 4), name))

    return results


def parse_duration(duration_or_beat: str | int | float, bpm: float = 120.0) -> float:
    """Parse a duration in seconds or a musical beat name at the given BPM."""
    if isinstance(duration_or_beat, (int, float)):
        sec = float(duration_or_beat)
        if sec <= 0:
            raise ValueError(f"Duration must be greater than zero, got {sec}.")
        return sec

    if isinstance(duration_or_beat, str):
        key = duration_or_beat.strip().lower()
        if key in BEAT_FRACTIONS:
            beat_sec = 60.0 / bpm
            return BEAT_FRACTIONS[key] * beat_sec
        try:
            sec = float(key)
            if sec <= 0:
                raise ValueError(f"Duration must be greater than zero, got {sec}.")
            return sec
        except ValueError as error:
            raise ValueError(f"Unknown beat name or duration '{duration_or_beat}'.") from error

    raise ValueError("Duration must be a number in seconds or a beat name like 'quarter' or 'half'.")


def generate_tone_pcm(
    frequency: str | int | float,
    duration: str | int | float,
    sample_rate: int = 8000,
    volume: float = 0.85,
    bpm: float = 120.0,
) -> bytes:
    """Synthesize raw 16-bit mono little-endian PCM audio samples for a sine tone.
    
    Accepts note names (e.g. 'C4', 'A4') or frequencies (Hz), and duration
    in seconds or musical beat names (e.g. 'quarter', 'half').
    Enriches lower octaves with subtle harmonics for loud, crisp playback
    on miniature robotics speakers.
    """
    freq = parse_note_frequency(frequency)
    dur = parse_duration(duration, bpm=bpm)
    if dur <= 0:
        return b""

    total_samples = int(sample_rate * dur)
    amplitude = max(0.0, min(1.0, volume)) * 32767.0
    out = bytearray(total_samples * 2)

    if freq <= 0.0:
        # Silence
        return bytes(out)

    for i in range(total_samples):
        t = float(i) / float(sample_rate)
        # Apply smooth 5ms attack/decay envelope to prevent speaker clicking
        envelope = 1.0
        fade_samples = int(sample_rate * 0.005)
        if fade_samples > 0:
            if i < fade_samples:
                envelope = i / fade_samples
            elif i > total_samples - fade_samples:
                envelope = (total_samples - i) / fade_samples

        phase = 2.0 * math.pi * freq * t
        if freq < 800.0:
            wave_val = 0.70 * math.sin(phase) + 0.20 * math.sin(2.0 * phase) + 0.10 * math.sin(3.0 * phase)
        else:
            wave_val = 0.85 * math.sin(phase) + 0.15 * math.sin(2.0 * phase)

        sample_val = int(amplitude * envelope * wave_val)
        sample_val = max(-32768, min(32767, sample_val))
        struct.pack_into("<h", out, i * 2, sample_val)

    return bytes(out)


def generate_tone_wav(
    frequency: str | int | float,
    duration: str | int | float | None = None,
    sample_rate: int = 8000,
    volume: float = 0.85,
    bpm: float = 120.0,
    *,
    duration_seconds: str | int | float | None = None,
) -> bytes:
    """Synthesize a complete RIFF WAV audio file containing a pure sine tone.
    
    Accepts note names (e.g. 'C4', 'A4') or frequencies (Hz), and duration
    in seconds or musical beat names (e.g. 'quarter', 'half').
    """
    actual_duration = duration_seconds if duration_seconds is not None else (duration if duration is not None else 1.0)
    pcm = generate_tone_pcm(frequency, actual_duration, sample_rate=sample_rate, volume=volume, bpm=bpm)
    buffer = io.BytesIO()
    with wave.open(buffer, "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(sample_rate)
        wf.writeframes(pcm)
    return buffer.getvalue()


def generate_melody_wav(
    melody: list[tuple[Any, Any]],
    bpm: float = 120.0,
    sample_rate: int = 8000,
    volume: float = 0.5,
) -> bytes:
    """Synthesize a sequence of (note, duration) pairs into a complete RIFF WAV audio file."""
    pcm_chunks = []
    for note, dur in melody:
        freq = parse_note_frequency(note)
        sec = parse_duration(dur, bpm=bpm)
        pcm_chunks.append(generate_tone_pcm(freq, sec, sample_rate=sample_rate, volume=volume))

    combined_pcm = b"".join(pcm_chunks)
    buffer = io.BytesIO()
    with wave.open(buffer, "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(sample_rate)
        wf.writeframes(combined_pcm)
    return buffer.getvalue()


def generate_lion_roar_wav(
    duration: float = 1.25,
    sample_rate: int = 8000,
    volume: float = 0.95,
) -> bytes:
    """Synthesize an acoustic physical model of a male lion's roar into a standard RIFF WAV.

    Acoustic Model Features:
    - Low fundamental pitch sweep (inceptive growl swell 75->140 Hz, explosive roar arc 140->240->160 Hz,
      and guttural chest decay down to 55 Hz).
    - Multi-harmonic vocal fold superposition (f0, 2f0, 3f0, 4f0) with subharmonic chest rumble (f0 / 2).
    - Dynamic soft-palate / vocal fold tremolo flutter (22 Hz tissue vibration).
    - Filtered raspy friction breath noise dynamically blended across the blast.
    - Non-linear soft-clipping saturation (hyperbolic tangent) for fierce guttural animal rasp.

    Args:
        duration: Total roar duration in seconds (default: 1.25s).
        sample_rate: PCM sample rate (default: 8000 Hz, matching native ISD2130 rate).
        volume: Output amplitude scaling (0.0 to 1.0, default: 0.95).

    Returns:
        bytes: 16-bit mono RIFF WAV audio bytes.
    """
    import random
    total_samples = int(duration * sample_rate)
    out = bytearray(total_samples * 2)
    rng = random.Random(1337)
    phase = 0.0
    phase_sub = 0.0
    noise_filter = 0.0

    for i in range(total_samples):
        t = i / sample_rate
        p = i / total_samples
        if p < 0.2:
            f0 = 75.0 + (140.0 - 75.0) * (p / 0.2)
            env = 0.3 + 0.7 * (p / 0.2)
        elif p < 0.65:
            climax_p = (p - 0.2) / 0.45
            f0 = 140.0 + 100.0 * math.sin(climax_p * math.pi)
            env = 1.0
        else:
            decay_p = (p - 0.65) / 0.35
            f0 = 160.0 - (160.0 - 55.0) * decay_p
            env = max(0.0, 1.0 - (decay_p ** 1.3))

        flutter = 0.75 + 0.25 * math.sin(2.0 * math.pi * 22.0 * t)
        phase += 2.0 * math.pi * f0 / sample_rate
        phase_sub += 2.0 * math.pi * (f0 * 0.5) / sample_rate

        vocal = (
            0.40 * math.sin(phase) +
            0.30 * math.sin(2.0 * phase + 0.4) +
            0.22 * math.sin(3.0 * phase + 0.9) +
            0.15 * math.sin(4.0 * phase + 1.4) +
            0.28 * math.sin(phase_sub)
        )

        raw_noise = rng.uniform(-1.0, 1.0)
        noise_filter = 0.7 * noise_filter + 0.3 * raw_noise
        noise_mix = 0.35 * noise_filter * (1.2 if (0.2 <= p <= 0.7) else 0.8)
        sample = math.tanh((vocal + noise_mix) * flutter * env * 1.6)

        max_amp = max(0.0, min(1.0, volume)) * 32767.0
        val = int(max(-32767.0, min(32767.0, sample * max_amp)))
        out[i * 2] = val & 0xFF
        out[i * 2 + 1] = (val >> 8) & 0xFF

    buffer = io.BytesIO()
    with wave.open(buffer, "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(sample_rate)
        wf.writeframes(out)
    return buffer.getvalue()
