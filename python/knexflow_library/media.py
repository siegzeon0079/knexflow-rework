"""Media, audio sequencing, procedural LCD animation, and hardware sound resolution services for KnexBox."""

from __future__ import annotations

from pathlib import Path
from typing import TYPE_CHECKING, Any, Sequence

from .builder import ASCII_ANIMATIONS, _collect_tone_nodes

if TYPE_CHECKING:
    from .box import KnexBox


def validate_frames(frames: list[bytes | bytearray] | Sequence[bytes | bytearray]) -> list[bytes]:
    """Validate and copy a sequence of 1,024-byte LCD bitmap frames (up to 32)."""
    from .image import FRAME_BYTES, MAX_FRAMES
    if len(frames) > MAX_FRAMES:
        raise ValueError(f"At most {MAX_FRAMES} frames are supported, got {len(frames)}.")
    for idx, f in enumerate(frames):
        if len(f) != FRAME_BYTES:
            raise ValueError(f"Frame {idx} must be exactly {FRAME_BYTES} bytes, got {len(f)}.")
    return [bytes(f) for f in frames]


def validate_single_frame(existing_count: int, frame_bytes: bytes | bytearray) -> bytes:
    """Validate a single 1,024-byte bitmap frame before appending."""
    from .image import FRAME_BYTES, MAX_FRAMES
    if existing_count >= MAX_FRAMES:
        raise ValueError(f"Cannot add more than {MAX_FRAMES} frames.")
    if len(frame_bytes) != FRAME_BYTES:
        raise ValueError(f"Frame must be exactly {FRAME_BYTES} bytes, got {len(frame_bytes)}.")
    return bytes(frame_bytes)


def generate_procedural_animation(box: KnexBox, animation_type: str = "eyes") -> list[bytes]:
    """Generate and attach procedural 128x64 animated frames."""
    from .image import (
        generate_dashboard_frames,
        generate_lion_mascot_animation,
        generate_oiia_spinning_cat_animation,
        generate_radar_sweep_animation,
        generate_reaction_timer_frames,
        generate_robot_eyes_animation,
    )
    atype = animation_type.strip().lower()
    if atype in ("lion", "mascot", "lion_mascot", "pride"):
        frames = generate_lion_mascot_animation()
    elif atype in ("eyes", "robot_eyes"):
        frames = generate_robot_eyes_animation()
    elif atype in ("radar", "sweep"):
        frames = generate_radar_sweep_animation()
    elif atype in ("oiia", "cat", "oiia_cat", "spinning_cat"):
        frames = generate_oiia_spinning_cat_animation()
    elif atype in ("dashboard", "dash", "telemetry"):
        frames = generate_dashboard_frames()
    elif atype in ("reaction", "stopwatch", "timer"):
        frames = generate_reaction_timer_frames()
    else:
        raise ValueError(
            f"Unknown procedural animation '{animation_type}'. "
            "Supported: 'lion'/'mascot', 'eyes', 'radar', 'oiia'/'cat', 'dashboard', 'reaction'."
        )
    box.set_images(frames)
    return frames


def sequence_melody(
    box: KnexBox,
    melody: str | list[Any],
    bpm: float = 120.0,
    volume: int = 100,
) -> KnexBox:
    """Play a melody from a compact string DSL or list of (note, beat) tuples."""
    if isinstance(melody, str):
        from .audio import parse_melody_string
        notes = parse_melody_string(melody, bpm=bpm)
        for freq, dur, name in notes:
            if freq <= 0.0 or name.upper() in ("R", "REST", "P", "PAUSE"):
                box.wait(dur)
            else:
                box.tone(freq, dur, volume=volume)
        return box

    from .audio import parse_duration, parse_note_frequency
    for item in melody:
        if isinstance(item, (tuple, list)) and len(item) >= 2:
            note = item[0]
            dur = item[1]
            try:
                freq = parse_note_frequency(note)
            except Exception:
                freq = 0.0
            if freq <= 0.0 or str(note).strip().upper() in ("R", "REST", "P", "PAUSE"):
                sec = parse_duration(dur, bpm=bpm)
                box.wait(sec)
            else:
                box.tone(note, dur, volume=volume)
    return box


def sequence_rtttl(
    box: KnexBox,
    rtttl_or_preset: str,
    bpm: float | None = None,
    volume: int = 100,
) -> KnexBox:
    """Play an RTTTL ringtone string or preset name."""
    from .audio import parse_rtttl
    _, notes = parse_rtttl(rtttl_or_preset, override_bpm=bpm)
    for freq, dur, name in notes:
        if freq <= 0.0 or name.upper() in ("P", "R", "REST", "PAUSE"):
            box.wait(dur)
        else:
            box.tone(freq, dur, volume=volume)
    return box


def sequence_ascii_animation(
    box: KnexBox,
    line: int,
    animation_name: str,
    frame_duration: float = 0.2,
) -> KnexBox:
    """Play a named built-in ASCII animation preset on an LCD line."""
    name_clean = animation_name.strip().lower()
    if name_clean not in ASCII_ANIMATIONS:
        avail = ", ".join(sorted(ASCII_ANIMATIONS.keys()))
        raise ValueError(f"Unknown ASCII animation '{animation_name}'. Available: {avail}")
    return box.animate_text(line=line, frames=ASCII_ANIMATIONS[name_clean], frame_duration=frame_duration)


def sequence_frame_animation(
    box: KnexBox,
    start_frame: int = 0,
    end_frame: int | None = None,
    frame_duration: float = 0.1,
    repeat: int = 1,
) -> KnexBox:
    """Sequence a series of bitmap image frames on the LCD screen."""
    if end_frame is None:
        if box._images:
            end_frame = len(box._images) - 1
        else:
            end_frame = start_frame

    if not (0 <= start_frame <= 31) or not (0 <= end_frame <= 31):
        raise ValueError(f"Frame indices must be in 0..31 range (got {start_frame}..{end_frame}).")

    step = 1 if start_frame <= end_frame else -1
    frame_sequence = list(range(start_frame, end_frame + step, step))

    for _ in range(max(1, repeat)):
        for f_idx in frame_sequence:
            box.display_image(f_idx)
            if frame_duration > 0:
                box.wait(frame_duration)
    return box


def sequence_mascot(
    box: KnexBox,
    animated: bool = False,
    frame_duration: float = 0.12,
    sound: bool = True,
) -> KnexBox:
    """Display the official K'NEX Flow Lion feline mascot on the LCD."""
    from .image import generate_lion_mascot_animation, generate_lion_mascot_frame
    if animated:
        frames = generate_lion_mascot_animation(16)
        box.set_images(frames)
        if sound and len(frames) >= 12:
            box.play_animation(start_frame=0, end_frame=5, frame_duration=frame_duration)
            box.roar(sound=True)
            return box.play_animation(start_frame=7, end_frame=len(frames) - 1, frame_duration=frame_duration)
        else:
            return box.play_animation(start_frame=0, end_frame=len(frames) - 1, frame_duration=frame_duration)
    else:
        box.set_images([generate_lion_mascot_frame(roaring=False)])
        return box.display_image(0)


def sequence_roar(box: KnexBox, sound: bool = True) -> KnexBox:
    """Display the roaring lion mascot frame and trigger roar audio."""
    from .image import generate_lion_mascot_frame
    if not box._images:
        box.set_images([generate_lion_mascot_frame(roaring=True)])
        box.display_image(0)
    else:
        roar_idx = min(6, len(box._images) - 1)
        box.display_image(roar_idx)
    if sound:
        try:
            from .audio_compiler import get_lion_roar_sound_payload, is_audio_compiler_available
            if is_audio_compiler_available():
                if not box._sounds:
                    box.set_sounds([get_lion_roar_sound_payload()])
                box.sound(0)
            else:
                box.play_rtttl("lion_roar")
        except Exception:
            box.play_rtttl("lion_roar")
    return box


def resolve_tone_hardware_map(
    box: KnexBox,
    hardware_sound: bool | None = None,
    *,
    audio_quality: str = "high",
) -> tuple[dict[int, int] | None, list[bytes]]:
    """Collect tone nodes across charts and optionally compile them to ISD2130 ADPCM payloads."""
    tone_nodes = _collect_tone_nodes(box._blocks)
    for t in box._threads:
        for branch in t.statements.values():
            tone_nodes.extend(_collect_tone_nodes(branch))
    for p in box._procedures:
        for branch in p.statements.values():
            tone_nodes.extend(_collect_tone_nodes(branch))

    sound_map: dict[int, int] | None = None
    auto_sounds: list[bytes] = []

    if tone_nodes:
        from .audio_compiler import compile_tones_to_sound_area, is_audio_compiler_available

        should_compile_audio = hardware_sound
        if should_compile_audio is None:
            should_compile_audio = (len(box._sounds) == 0) and is_audio_compiler_available()

        if should_compile_audio:
            unique_tones: list[tuple[float, float]] = []
            tone_to_id: dict[tuple[float, float], int] = {}
            for t in tone_nodes:
                freq = float(t.fields.get("FREQ", "440.0"))
                dur = float(t.fields.get("DURATION", "0.5"))
                key = (round(freq, 2), round(dur, 4))
                if key not in tone_to_id:
                    tone_to_id[key] = len(unique_tones)
                    unique_tones.append((freq, dur))

            _, _, _, raw_sounds = compile_tones_to_sound_area(unique_tones, quality=audio_quality)
            from .audio_pipeline import _AutoSoundBundle

            tone_descriptors = [
                {
                    "type": "tone",
                    "freq": round(freq, 2),
                    "durationMs": max(1, round(dur * 1000)),
                    "offloadable": True,
                }
                for freq, dur in unique_tones
            ]
            auto_sounds = _AutoSoundBundle(raw_sounds, tone_descriptors, sample_rate=5333)
            sound_map = {}
            for t in tone_nodes:
                freq = float(t.fields.get("FREQ", "440.0"))
                dur = float(t.fields.get("DURATION", "0.5"))
                key = (round(freq, 2), round(dur, 4))
                sound_map[id(t)] = tone_to_id[key]

    return sound_map, auto_sounds

