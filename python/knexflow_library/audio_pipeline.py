"""Audio synthesis preprocessing and soundArea asset packaging for K'NEX Flow.

Extracts visual audio synth blocks from Blockly XML workspaces, generates
synthesized PCM/WAV data, compresses them into ISD2130 ADPCM payloads, and
attaches the resulting soundArea to compiled controller program packages.
"""

from __future__ import annotations

import base64
from typing import Any
import xml.etree.ElementTree as ET


def _local_name(tag: str) -> str:
    """Return XML element tag without namespace prefix."""
    return tag.split("}")[-1] if "}" in tag else tag


def _field(block: ET.Element, name: str, default: str) -> str:
    """Extract named field text from block element."""
    for child in block:
        if _local_name(child.tag) == "field" and child.get("name") == name:
            return (child.text or "").strip()
    return default


class _AutoSoundBundle(list):
    """List of compressed ISD2130 payloads paired with ESP32 offload descriptors."""

    def __init__(
        self,
        payloads: list[bytes] | None = None,
        descriptors: list[dict[str, Any]] | None = None,
        sample_rate: int = 8000,
    ) -> None:
        super().__init__(payloads or [])
        self.descriptors: list[dict[str, Any]] = list(descriptors or [])
        self.sample_rate: int = sample_rate


def preprocess_audio_synth_blocks(root: ET.Element, *, quality: str = "high") -> list[bytes]:
    """Synthesize ISD2130 ADPCM sound assets for Blockly audio synth blocks in-place.

    Rewrites knex_play_note, knex_tone, knex_play_synth, knex_synth_custom, and
    knex_play_melody blocks into knex_sound_output blocks referencing sequential
    sound indices (0, 1, ...) and returns the list of compressed ISD2130 payloads.
    Falls back to knex_wait if audio compiler is unavailable.
    """
    audio_types = {
        "knex_play_note",
        "knex_tone",
        "knex_play_synth",
        "knex_synth_effect",
        "knex_synth_custom",
        "knex_play_melody",
        "knex_audio_cue",
        "knex_voice_say",
    }
    audio_blocks = [
        el for el in root.iter()
        if _local_name(el.tag) in ("block", "shadow") and (el.get("type") or "").strip() in audio_types
    ]
    if not audio_blocks:
        return []

    from .audio_compiler import (
        compile_tone_payload,
        compile_wav_payload,
        get_lion_roar_sound_payload,
        is_audio_compiler_available,
    )
    if not is_audio_compiler_available():
        return []

    from .audio import RTTTL_PRESETS, generate_melody_wav, parse_note_frequency, parse_rtttl
    from .audio_cues import synthesize_cue_wav, synthesize_voice_wav
    from .synth import RETRO_PRESETS, SynthParams, synthesize_wav

    payloads: list[bytes] = []
    descriptors: list[dict[str, Any]] = []
    key_to_index: dict[str, int] = {}

    existing_indices = [
        int(_field(el, "SOUND_INDEX", "-1"))
        for el in root.iter()
        if _local_name(el.tag) in ("block", "shadow")
        and (el.get("type") or "").strip() == "knex_sound_output"
        and _field(el, "SOUND_INDEX", "").isdigit()
    ]
    base_index = (max(existing_indices) + 1) if existing_indices else 0

    def _set_block_fields(el: ET.Element, new_type: str, fields: list[tuple[str, str]]) -> None:
        el.set("type", new_type)
        old_fields = [c for c in list(el) if _local_name(c.tag) == "field"]
        for c in old_fields:
            el.remove(c)
        for idx, (k, v) in enumerate(fields):
            if new_type == "knex_sound_output" and k == "SOUND_INDEX":
                v = str(int(v) + base_index)
            f_el = ET.Element("field", {"name": k})
            f_el.text = v
            el.insert(idx, f_el)

    for el in audio_blocks:
        btype = el.get("type", "")
        vol = _field(el, "VOLUME", "100")

        if btype == "knex_play_note":
            note_str = _field(el, "NOTE", "C4").strip()
            try:
                dur = max(0.05, float(_field(el, "DURATION", "0.5")))
            except (ValueError, TypeError):
                dur = 0.5
            try:
                freq = parse_note_frequency(note_str)
            except ValueError:
                freq = 261.63
            if freq <= 0.0:
                _set_block_fields(el, "knex_wait", [("SECONDS", str(dur))])
                continue
            key = f"tone:{freq:.2f}:{dur:.3f}"
            if key not in key_to_index:
                key_to_index[key] = len(payloads)
                payloads.append(compile_tone_payload(freq, dur, quality=quality))
                descriptors.append({
                    "type": "note",
                    "freq": round(freq, 2),
                    "durationMs": round(dur * 1000),
                    "offloadable": True,
                })
            s_idx = key_to_index[key]
            _set_block_fields(
                el,
                "knex_sound_output",
                [("SOUND_INDEX", str(s_idx)), ("ACTION", "1"), ("VOLUME", vol)],
            )

        elif btype == "knex_tone":
            try:
                freq = max(20.0, min(20000.0, float(_field(el, "FREQ", "440"))))
            except (ValueError, TypeError):
                freq = 440.0
            try:
                dur = max(0.05, float(_field(el, "DURATION", "0.5")))
            except (ValueError, TypeError):
                dur = 0.5
            key = f"tone:{freq:.2f}:{dur:.3f}"
            if key not in key_to_index:
                key_to_index[key] = len(payloads)
                payloads.append(compile_tone_payload(freq, dur, quality=quality))
                descriptors.append({
                    "type": "tone",
                    "freq": round(freq, 2),
                    "durationMs": round(dur * 1000),
                    "offloadable": True,
                })
            s_idx = key_to_index[key]
            _set_block_fields(
                el,
                "knex_sound_output",
                [("SOUND_INDEX", str(s_idx)), ("ACTION", "1"), ("VOLUME", vol)],
            )

        elif btype in ("knex_play_synth", "knex_synth_effect"):
            effect = _field(el, "EFFECT", "lion_roar").strip().lower()
            key = f"synth:{effect}"
            if key not in key_to_index:
                key_to_index[key] = len(payloads)
                if effect == "lion_roar":
                    payloads.append(get_lion_roar_sound_payload(quality=quality))
                    descriptors.append({"type": "roar", "name": "lion_roar", "offloadable": False})
                else:
                    patch = RETRO_PRESETS.get(effect, RETRO_PRESETS["jump"])
                    payloads.append(compile_wav_payload(synthesize_wav(patch), quality=quality))
                    descriptors.append({
                        "type": "synth",
                        "startFreq": round(patch.start_freq, 2),
                        "endFreq": round(patch.end_freq if patch.end_freq is not None else patch.start_freq, 2),
                        "durationMs": round(patch.duration * 1000),
                        "waveform": patch.waveform,
                        "offloadable": patch.waveform in ("square", "sine", "sawtooth", "triangle", "noise"),
                    })
            s_idx = key_to_index[key]
            _set_block_fields(
                el,
                "knex_sound_output",
                [("SOUND_INDEX", str(s_idx)), ("ACTION", "1"), ("VOLUME", vol)],
            )

        elif btype == "knex_synth_custom":
            wf = _field(el, "WAVEFORM", "square").strip().lower()
            try:
                sf = max(20.0, min(10000.0, float(_field(el, "START_FREQ", "150"))))
            except (ValueError, TypeError):
                sf = 150.0
            try:
                ef = max(20.0, min(10000.0, float(_field(el, "END_FREQ", "600"))))
            except (ValueError, TypeError):
                ef = 600.0
            try:
                dur = max(0.05, min(5.0, float(_field(el, "DURATION", "0.25"))))
            except (ValueError, TypeError):
                dur = 0.25
            key = f"custom:{wf}:{sf:.1f}:{ef:.1f}:{dur:.3f}"
            if key not in key_to_index:
                key_to_index[key] = len(payloads)
                patch = SynthParams(
                    name="custom",
                    waveform=wf,
                    start_freq=sf,
                    end_freq=ef,
                    duration=dur,
                )
                payloads.append(compile_wav_payload(synthesize_wav(patch), quality=quality))
                descriptors.append({
                    "type": "synth",
                    "startFreq": round(sf, 2),
                    "endFreq": round(ef, 2),
                    "durationMs": round(dur * 1000),
                    "waveform": wf,
                    "offloadable": wf in ("square", "sine", "sawtooth", "triangle", "noise"),
                })
            s_idx = key_to_index[key]
            _set_block_fields(
                el,
                "knex_sound_output",
                [("SOUND_INDEX", str(s_idx)), ("ACTION", "1"), ("VOLUME", vol)],
            )

        elif btype == "knex_play_melody":
            melody = _field(el, "MELODY", "lion_fanfare").strip().lower()
            key = f"melody:{melody}"
            if key not in key_to_index:
                key_to_index[key] = len(payloads)
                if melody == "lion_roar":
                    payloads.append(get_lion_roar_sound_payload(quality=quality))
                    descriptors.append({"type": "roar", "name": "lion_roar", "offloadable": False})
                else:
                    try:
                        _, raw_notes = parse_rtttl(melody)
                    except ValueError:
                        _, raw_notes = parse_rtttl("lion_fanfare")
                    notes = [(f, d) for f, d, _ in raw_notes]
                    melody_quality = "fast" if quality == "high" else quality
                    payloads.append(
                        compile_wav_payload(
                            generate_melody_wav(notes, sample_rate=5333),
                            quality=melody_quality,
                        )
                    )
                    if melody in RTTTL_PRESETS:
                        descriptors.append({
                            "type": "melody",
                            "name": melody,
                            "offloadable": True,
                        })
                    else:
                        descriptors.append({
                            "type": "pairs",
                            "notes": [[round(f), max(50, round(d * 1000))] for f, d in notes],
                            "offloadable": True,
                        })
            s_idx = key_to_index[key]
            _set_block_fields(
                el,
                "knex_sound_output",
                [("SOUND_INDEX", str(s_idx)), ("ACTION", "1"), ("VOLUME", vol)],
            )

        elif btype == "knex_audio_cue":
            cue = _field(el, "CUE", "ready").strip().lower()
            wait_val = _field(el, "WAIT", "TRUE").strip().upper()
            act = "0" if wait_val in ("FALSE", "0", "NOWAIT", "ONCE") else "1"
            key = f"cue:{cue}"
            if key not in key_to_index:
                key_to_index[key] = len(payloads)
                payloads.append(compile_wav_payload(synthesize_cue_wav(cue), quality=quality))
                descriptors.append({"type": "cue", "name": cue, "offloadable": False})
            s_idx = key_to_index[key]
            _set_block_fields(
                el,
                "knex_sound_output",
                [("SOUND_INDEX", str(s_idx)), ("ACTION", act), ("VOLUME", vol)],
            )

        elif btype == "knex_voice_say":
            prompt = _field(el, "PROMPT", "ready").strip().lower().strip("\"'")
            wait_val = _field(el, "WAIT", "TRUE").strip().upper()
            act = "0" if wait_val in ("FALSE", "0", "NOWAIT", "ONCE") else "1"
            key = f"voice:{prompt}"
            if key not in key_to_index:
                key_to_index[key] = len(payloads)
                payloads.append(compile_wav_payload(synthesize_voice_wav(prompt), quality=quality))
                descriptors.append({"type": "voice", "name": prompt, "offloadable": False})
            s_idx = key_to_index[key]
            _set_block_fields(
                el,
                "knex_sound_output",
                [("SOUND_INDEX", str(s_idx)), ("ACTION", act), ("VOLUME", vol)],
            )

    return _AutoSoundBundle(payloads, descriptors, sample_rate=5333)


def attach_auto_sounds(manifest: dict[str, Any], auto_sounds: list[bytes]) -> dict[str, Any]:
    """Attach synthesized ISD2130 ADPCM sound payloads to a compiled manifest."""
    if not auto_sounds:
        return manifest
    from .packages import build_sound_area
    sound_area, sound_length, sound_checksum = build_sound_area(auto_sounds)
    manifest["soundArea"] = base64.b64encode(sound_area).decode("ascii")
    manifest["soundLength"] = sound_length
    manifest["soundChecksum"] = sound_checksum
    descriptors = getattr(auto_sounds, "descriptors", None)
    if isinstance(descriptors, list) and descriptors:
        manifest["soundDescriptors"] = descriptors
        manifest["soundSampleRate"] = int(getattr(auto_sounds, "sample_rate", 8000))
    return manifest

