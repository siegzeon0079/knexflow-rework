"""PyTello-style object-oriented programming interface for the K'NEX Control Box."""

from __future__ import annotations

import math
import re
import time
import xml.sax.saxutils
from datetime import datetime
from pathlib import Path
from typing import Any

from .compiler import compile_workspace
from .packages import CompiledProgram
from .transport import HidApiTransport, ProgramUploader, UploadResult


from . import kinematics as _kinematics
from . import media as _media
from .builder import (
    ASCII_ANIMATIONS,
    _BlockNode,
    _CaseContext,
    _DefaultContext,
    _ElifConditionContext,
    _ElseBranchContext,
    _EventHandlerContext,
    _ForRangeContext,
    _IfConditionContext,
    _LoopForeverContext,
    _ProcedureContext,
    _RepeatContext,
    _RepeatUntilContext,
    _SwitchContext,
    _ThreadContext,
    _WhileContext,
    _collect_tone_nodes,
    _render_chain,
)


class KnexBox:
    """High-level, PyTello-style controller for K'NEX robotics."""

    def __init__(self, name: str = "KnexBox Program"):
        self.name = name
        self._blocks: list[_BlockNode] = []
        self._threads: list[_BlockNode] = []
        self._procedures: list[_BlockNode] = []
        self._procedure_params: dict[str, list[str]] = {}
        self._scope_stack: list[list[_BlockNode]] = [self._blocks]
        self._sounds: list[bytes] = []
        self._images: list[bytes] = []
        self._last_if_context: _IfConditionContext | None = None

    @classmethod
    def from_text(cls, source: str, name: str = "Text Program") -> KnexBox:
        """Parse K'NEX text programming language source directly into a KnexBox."""
        from .parser import parse_text
        return parse_text(source, name=name)

    @property
    def _current_scope(self) -> list[_BlockNode]:
        return self._scope_stack[-1]

    def clear(self) -> KnexBox:
        """Reset all recorded blocks and procedures."""
        self._blocks.clear()
        self._threads.clear()
        self._procedures.clear()
        self._procedure_params.clear()
        self._scope_stack = [self._blocks]
        self._sounds.clear()
        self._images.clear()
        return self

    def set_images(self, frames: list[bytes | bytearray] | Sequence[bytes | bytearray]) -> KnexBox:
        """Attach 1,024-byte bitmap frames (up to 32) to the program package."""
        self._images = _media.validate_frames(frames)
        return self

    def add_image(self, frame_bytes: bytes | bytearray) -> KnexBox:
        """Add a single 1,024-byte bitmap frame to the package."""
        self._images.append(_media.validate_single_frame(len(self._images), frame_bytes))
        return self

    def load_gif(
        self,
        gif_path: str | Path,
        max_frames: int = 32,
        dither: bool = True,
        threshold: int = 128,
        invert: bool = False,
    ) -> list[bytes]:
        """Convert and attach frames from an animated GIF or image file."""
        from .image import convert_gif_to_frames
        frames = convert_gif_to_frames(
            gif_path, max_frames=max_frames, dither=dither, threshold=threshold, invert=invert
        )
        self.set_images(frames)
        return frames

    def generate_procedural_animation(self, animation_type: str = "eyes") -> list[bytes]:
        """Generate and attach procedural 128x64 animated frames ('lion'/'mascot', 'eyes', 'radar', 'oiia'/'cat', or 'dashboard')."""
        return _media.generate_procedural_animation(self, animation_type=animation_type)

    def set_sounds(self, sounds: list[bytes | bytearray]) -> KnexBox:
        """Attach compressed sound assets to be included in the compiled package."""
        self._sounds = [bytes(s) for s in sounds]
        return self

    def add_sound(self, sound_bytes: bytes | bytearray) -> KnexBox:
        """Add a single compressed sound asset to the package."""
        self._sounds.append(bytes(sound_bytes))
        return self

    def load_sound_bundle(self, bundle_path: str | Path) -> KnexBox:
        """Load and attach sound assets from a .knexsound or .zip bundle."""
        from .packages import import_sound_bundle
        sounds, _ = import_sound_bundle(bundle_path)
        self._sounds = sounds
        return self

    def export_sound_bundle(
        self, output_path: str | Path, metadata: dict[str, Any] | None = None
    ) -> Path:
        """Export attached sound assets to a portable .knexsound bundle archive."""
        from .packages import export_sound_bundle
        return export_sound_bundle(self._sounds, output_path, metadata=metadata)

    def tone(
        self,
        note_or_freq: str | int | float,
        duration: str | int | float = 0.5,
        volume: int = 100,
    ) -> KnexBox:
        """Play a tone at a given frequency (Hz) or musical note (e.g. 'C4', 'A4') for a duration.

        Similar to mBot / Makeblock buzzer API:
            box.tone(440, 0.5)            # 440 Hz for 0.5 seconds at 100% volume
            box.tone('C4', 'half', 30)    # Middle C half note at 30% volume

        Note on Hardware Compatibility:
            The K'NEX Control Box does not have a raw frequency synthesizer opcode
            in its firmware (firmware sound playback is opcode 0x0A targeting compressed
            audio payloads in the ISD2130 chip sound area). Tones preview interactively
            via the browser Web Audio API in the timeline player (box.show_timeline())
            and can be exported to standard WAV files (generate_tone_wav). When compiling
            for the controller, tone blocks are lowered to equivalent duration pauses
            (knex_wait) to maintain valid official bytecode and timing.
        """
        from .audio import parse_note_frequency, parse_duration
        freq = parse_note_frequency(note_or_freq)
        dur = parse_duration(duration)
        node = _BlockNode(
            "knex_tone",
            fields={
                "FREQ": str(freq),
                "DURATION": str(dur),
                "NOTE": str(note_or_freq).upper(),
                "VOLUME": str(int(volume)),
            },
        )
        self._current_scope.append(node)
        return self

    def play_note(self, note: str = "C4", beat: str = "quarter", volume: int = 100) -> KnexBox:
        """Play a musical note (e.g. 'C4', 'E4', 'G4') for a given beat ('quarter', 'half', 'whole')."""
        return self.tone(note, beat, volume=volume)

    def beep(self, frequency: float = 880.0, duration: float = 0.1, volume: int = 100) -> KnexBox:
        """Emit a short beep tone."""
        return self.tone(frequency, duration, volume=volume)

    def play_melody(
        self,
        melody: str | list[Any],
        bpm: float = 120.0,
        volume: int = 100,
    ) -> KnexBox:
        """Play a melody from a compact string DSL or list of (note, beat) tuples."""
        return _media.sequence_melody(self, melody=melody, bpm=bpm, volume=volume)

    def play_rtttl(
        self,
        rtttl_or_preset: str,
        bpm: float | None = None,
        volume: int = 100,
    ) -> KnexBox:
        """Play an RTTTL ringtone string or preset name."""
        return _media.sequence_rtttl(self, rtttl_or_preset=rtttl_or_preset, bpm=bpm, volume=volume)

    def sound(self, sound_id: int = 0, action: int = 1, volume: int = 100) -> KnexBox:
        """Play a sound from the attached ISD2130 sound area (Opcode 0x0A).

        Args:
            sound_id: Sound asset index in the sound directory (0-255).
            action: 0 = play once, 1 = play once and wait for completion, 2 = repeat, 3 = stop sound.
            volume: Output volume percentage (0-100%).
        """
        node = _BlockNode(
            "knex_sound_output",
            fields={
                "SOUND_INDEX": str(int(sound_id)),
                "ACTION": str(int(action)),
                "VOLUME": str(int(volume)),
            },
        )
        self._current_scope.append(node)
        return self

    def set_drivetrain(
        self,
        left: str = "A",
        right: str = "B",
        wheel_diameter: float = 54.0,
        track_width: float = 135.0,
    ) -> KnexBox:
        """Configure mobile robot drivetrain geometry and motor port mapping.

        Args:
            left: Motor port driving the left wheel ('A', 'B', 'C', or 'D').
            right: Motor port driving the right wheel ('A', 'B', 'C', or 'D').
            wheel_diameter: Calibrated wheel diameter in millimeters (default 54.0mm).
            track_width: Calibrated axle track width distance between wheel centers in mm (default 135.0mm).
        """
        node = _BlockNode(
            "knex_drivetrain_config",
            fields={
                "LEFT": str(left).strip().upper(),
                "RIGHT": str(right).strip().upper(),
                "WHEEL_DIAMETER": str(wheel_diameter),
                "TRACK_WIDTH": str(track_width),
            },
        )
        self._current_scope.append(node)
        return self

    drivetrain = set_drivetrain

    def drive(
        self,
        direction: str = "forward",
        distance: float = 20.0,
        unit: str = "cm",
        speed: int = 40,
    ) -> KnexBox:
        """Drive forward or reverse with exact distance and unit."""
        node = _BlockNode(
            "knex_drive_distance",
            fields={
                "DIRECTION": str(direction).lower(),
                "DISTANCE": str(distance),
                "UNIT": str(unit).lower(),
                "SPEED": str(speed),
            },
        )
        self._current_scope.append(node)
        return self

    def turn(
        self,
        direction: str = "right",
        degrees: float = 90.0,
        speed: int = 35,
    ) -> KnexBox:
        """Spin turn robot in place by an angle in degrees."""
        node = _BlockNode(
            "knex_turn_degrees",
            fields={
                "DIRECTION": str(direction).lower(),
                "DEGREES": str(degrees),
                "SPEED": str(speed),
            },
        )
        self._current_scope.append(node)
        return self

    def note(self, note: str = "C4", duration: float = 0.5, volume: int = 100) -> KnexBox:
        """Play a musical note (e.g. 'C4', 'A4') for duration in seconds."""
        node = _BlockNode(
            "knex_play_note",
            fields={
                "NOTE": str(note).upper(),
                "DURATION": str(duration),
                "VOLUME": str(int(volume)),
            },
        )
        self._current_scope.append(node)
        return self

    def synth(self, effect: str = "laser", volume: int = 100) -> KnexBox:
        """Play a retro synthesizer preset sound effect."""
        node = _BlockNode(
            "knex_play_synth",
            fields={
                "EFFECT": str(effect).lower(),
                "VOLUME": str(int(volume)),
            },
        )
        self._current_scope.append(node)
        return self

    def melody(self, melody_name_or_str: str = "star_wars", volume: int = 100) -> KnexBox:
        """Play a named melody preset or sequence."""
        node = _BlockNode(
            "knex_play_melody",
            fields={
                "MELODY": str(melody_name_or_str),
                "VOLUME": str(int(volume)),
            },
        )
        self._current_scope.append(node)
        return self

    def cue(self, name: str = "ready", volume: int = 100, wait: bool = True) -> KnexBox:
        """Play an autonomous acoustic telemetry feedback cue (Opcode 0x0A).

        Available cues:
            'ready' (or 'boot'): Ascending 4-tone chime (C5 -> E5 -> G5 -> C6).
            'obstacle' (or 'warning', 'alert'): Fast pulsed 2-tone alert ping.
            'error' (or 'stall', 'fail'): Low downward stall buzz (180 Hz -> 80 Hz).
            'success' (or 'goal', 'complete', 'fanfare'): Triumphant fanfare chord.
            'scan' (or 'ping', 'sonar'): Exponential active sonar chirp.
            'click' (or 'ack', 'tick'): Crisp 25ms button/tick acknowledgment.
            'low_battery' (or 'battery'): Alternating descending warning tone.

        Args:
            name: Acoustic cue preset name.
            volume: Output volume percentage (0-100%).
            wait: If True, waits for cue playback to complete before advancing;
                  if False, plays asynchronously in background.
        """
        node = _BlockNode(
            "knex_audio_cue",
            fields={
                "CUE": str(name).strip().lower(),
                "WAIT": "TRUE" if wait else "FALSE",
                "VOLUME": str(int(volume)),
            },
        )
        self._current_scope.append(node)
        return self

    def say(self, prompt: str = "ready", volume: int = 100, wait: bool = True) -> KnexBox:
        """Speak a robotic voice cue prompt via procedural formant synthesis (Opcode 0x0A).

        Available vocabulary prompts:
            'ready', 'go', 'obstacle', 'warning', 'stop', 'error', 'complete' (or 'goal').

        Args:
            prompt: Speech prompt vocabulary word.
            volume: Output volume percentage (0-100%).
            wait: If True, waits for voice prompt playback to complete before advancing;
                  if False, speaks asynchronously in background.
        """
        node = _BlockNode(
            "knex_voice_say",
            fields={
                "PROMPT": str(prompt).strip().lower().strip('"\''),
                "WAIT": "TRUE" if wait else "FALSE",
                "VOLUME": str(int(volume)),
            },
        )
        self._current_scope.append(node)
        return self

    def motor(
        self,
        port: str,
        speed: int = 40,
        direction: str = "forward",
        rotations: float | None = None,
    ) -> KnexBox:
        """Command a motor with port, speed, direction, and optional rotations.

        Example:
            box.motor("A", speed=50, direction="forward")
            box.motor("B", speed=-30)  # Negative speed automatically reverses
            box.motor("C", speed=60, rotations=2.5)  # Rotation-limited action
        """
        port_upper = port.strip().upper()
        if port_upper not in ("A", "B", "C", "D"):
            raise ValueError(f"Motor port must be A, B, C, or D, got '{port}'.")

        # Handle negative speed by inverting direction
        dir_lower = direction.strip().lower()
        if dir_lower in ("forward", "fwd"):
            is_forward = True
        elif dir_lower in ("reverse", "rev"):
            is_forward = False
        else:
            raise ValueError(f"Direction must be forward or reverse, got '{direction}'.")

        if isinstance(speed, (int, float)):
            actual_speed = speed
            if actual_speed < 0:
                is_forward = not is_forward
                actual_speed = abs(actual_speed)
            spd_str = str(actual_speed)
        else:
            spd_str = str(speed).strip()

        dir_field = "fwd" if is_forward else "rev"

        if rotations is not None:
            node = _BlockNode(
                "knex_motor_rotations",
                fields={
                    "MOTOR": port_upper,
                    "DIRECTION": dir_field,
                    "SPEED": spd_str,
                    "ROTATIONS": str(rotations).strip(),
                },
            )
        else:
            node = _BlockNode(
                "knex_motor_run",
                fields={
                    "MOTOR": port_upper,
                    "DIRECTION": dir_field,
                    "SPEED": spd_str,
                },
            )
        self._current_scope.append(node)
        return self

    # Alias for convenience / shorthand
    moto = motor

    def motor_pair(
        self,
        port1: str | dict[str, Any],
        port2: str | dict[str, Any],
        speed1: int = 40,
        speed2: int = 40,
        direction1: str = "forward",
        direction2: str = "forward",
        rotations: float | None = None,
        action: str | None = None,
    ) -> KnexBox:
        """Run two motors synchronously (e.g. differential steering)."""
        if isinstance(port1, dict):
            direction1 = str(port1.get("direction", direction1))
            speed1 = int(port1.get("speed", speed1))
            port1 = str(port1.get("port", "A"))
        if isinstance(port2, dict):
            direction2 = str(port2.get("direction", direction2))
            speed2 = int(port2.get("speed", speed2))
            port2 = str(port2.get("port", "B"))

        p1 = port1.strip().upper()
        p2 = port2.strip().upper()
        if p1 not in ("A", "B", "C", "D") or p2 not in ("A", "B", "C", "D"):
            raise ValueError("Motor ports must be A, B, C, or D.")
        if p1 == p2:
            raise ValueError("A coordinated motor command must use two different motor ports.")

        dir1 = "fwd" if direction1.strip().lower() in ("forward", "fwd") else "rev"
        dir2 = "fwd" if direction2.strip().lower() in ("forward", "fwd") else "rev"

        s1 = speed1
        s2 = speed2
        if s1 < 0:
            dir1 = "rev" if dir1 == "fwd" else "fwd"
            s1 = abs(s1)
        if s2 < 0:
            dir2 = "rev" if dir2 == "fwd" else "fwd"
            s2 = abs(s2)

        has_rotations = (rotations is not None and rotations > 0) or (action == "rotations")
        fields = {
            "MOTOR1": p1,
            "DIRECTION1": dir1,
            "SPEED1": str(s1),
            "MOTOR2": p2,
            "DIRECTION2": dir2,
            "SPEED2": str(s2),
            "ACTION": "rotations" if has_rotations else "indefinite",
        }
        if has_rotations and rotations is not None:
            fields["ROTATIONS"] = str(int(rotations) if float(rotations).is_integer() else rotations)

        self._current_scope.append(_BlockNode("knex_motor_pair", fields=fields))
        return self

    def wait(self, seconds: float = 1.0) -> KnexBox:
        """Pause execution for the specified duration (seconds)."""
        node = _BlockNode("knex_wait", fields={"SECONDS": str(seconds)})
        self._current_scope.append(node)
        return self

    def led(self, port: int = 1, on: bool | str = True) -> KnexBox:
        """Set the sensor LED on or off on a colour-light sensor port (1–6)."""
        if not 1 <= port <= 6:
            raise ValueError("Sensor port must be 1, 2, 3, 4, 5, or 6.")
        if isinstance(on, str):
            is_on = on.strip().upper() not in ("OFF", "0", "FALSE")
        else:
            is_on = bool(on)
        node = _BlockNode(
            "knex_sensor_led",
            fields={"PORT": str(port), "STATE": "ON" if is_on else "OFF"},
        )
        self._current_scope.append(node)
        return self

    sensor_led = led

    def gain(self, port: int = 1, gain: int | str = 0) -> KnexBox:
        """Set sensitivity gain (0, 1, 2, or S0–S2) on a colour-light sensor port (1–6)."""
        if not 1 <= port <= 6:
            raise ValueError("Sensor port must be 1, 2, 3, 4, 5, or 6.")
        if isinstance(gain, str):
            g_clean = gain.strip().upper()
            if g_clean.startswith("S"):
                g_clean = g_clean[1:]
            gain_val = int(g_clean)
        else:
            gain_val = int(gain)
        if gain_val not in (0, 1, 2, 3):
            raise ValueError("Sensor gain must be 0, 1, 2, or 3 (S0–S3).")
        node = _BlockNode(
            "knex_sensor_gain",
            fields={"PORT": str(port), "GAIN": str(gain_val)},
        )
        self._current_scope.append(node)
        return self

    sensor_gain = gain

    def output(self, channel: int = 0, value: str = "off") -> KnexBox:
        """Control TriLED outputs on channel 0 or 1.

        Values: 'off', 'red', 'green', 'yellow', 'notset'.
        """
        if channel not in (0, 1):
            raise ValueError("Output channel must be 0 or 1.")
        clean_val = value.strip().lower().replace(" ", "").replace("-", "")
        node = _BlockNode(
            "knex_output_value",
            fields={"OUTPUT": str(channel), "VALUE": clean_val},
        )
        self._current_scope.append(node)
        return self

    set_output = output
    triled = output
    led_output = output

    def display_text(self, line: int = 0, text: str = "") -> KnexBox:
        """Display text on LCD line 0, 1, 2, or 3 (up to 120 characters)."""
        if line not in (0, 1, 2, 3):
            raise ValueError(f"LCD line must be 0, 1, 2, or 3, got {line}.")
        if len(text) > 120 or re.search(r"[\x00-\x1f]", text):
            raise ValueError("LCD text must be 120 characters or fewer and cannot contain control characters.")
        node = _BlockNode(
            "knex_display_text",
            fields={"LINE": str(line), "TEXT": text},
        )
        self._current_scope.append(node)
        return self

    def display_clear(self) -> KnexBox:
        """Clear all lines of the controller LCD."""
        node = _BlockNode("knex_display_clear")
        self._current_scope.append(node)
        return self

    def animate_text(
        self,
        line: int,
        frames: list[str],
        frame_duration: float = 0.2,
    ) -> KnexBox:
        """Sequence multiple text frames on an LCD line with a delay between frames.

        Args:
            line: LCD line index (0, 1, 2, or 3).
            frames: Sequence of text strings to display frame-by-frame.
            frame_duration: Pause in seconds after displaying each frame.

        Example:
            box.animate_text(1, ["( o   o )", "( -   - )", "( o   o )"], frame_duration=0.15)
        """
        if line not in (0, 1, 2, 3):
            raise ValueError(f"LCD line must be 0, 1, 2, or 3, got {line}.")
        for frame in frames:
            self.display_text(line=line, text=frame)
            if frame_duration > 0:
                self.wait(frame_duration)
        return self

    def play_ascii_animation(
        self,
        line: int,
        animation_name: str,
        frame_duration: float = 0.2,
    ) -> KnexBox:
        """Play a named built-in ASCII animation preset on an LCD line."""
        return _media.sequence_ascii_animation(self, line=line, animation_name=animation_name, frame_duration=frame_duration)

    def use_robot_eyes(self) -> KnexBox:
        """Attach 128x64 animated robot eyes frames to this package."""
        self.generate_procedural_animation("eyes")
        return self

    def use_dashboard_images(self) -> KnexBox:
        """Attach 128x64 diagnostic dashboard telemetry frames to this package."""
        self.generate_procedural_animation("dashboard")
        return self

    def use_radar_images(self) -> KnexBox:
        """Attach 128x64 rotating radar sweep frames to this package."""
        self.generate_procedural_animation("radar")
        return self

    def use_mascot_images(self) -> KnexBox:
        """Attach 128x64 lion mascot frames to this package."""
        self.generate_procedural_animation("lion")
        return self

    def show_expression(self, expression: str = "neutral") -> KnexBox:
        """Display an expressive robot eye emotion or named screen preset."""
        if not self._images:
            self.use_robot_eyes()
        return self.display_image(expression)

    def display_image(self, index: int | str = 0) -> KnexBox:
        """Display a 128x64 bitmap graphic frame on the controller LCD (Opcode 0x0B)."""
        idx_str = str(index).strip().lower()
        if idx_str not in ("clear", "255"):
            from .image import NAMED_IMAGE_PRESETS
            if idx_str in NAMED_IMAGE_PRESETS:
                idx_str = str(NAMED_IMAGE_PRESETS[idx_str])
            else:
                try:
                    val = int(idx_str)
                    if not (0 <= val <= 31):
                        raise ValueError(f"Image frame index must be between 0 and 31, got {val}.")
                except ValueError as error:
                    raise ValueError(
                        f"Image frame index must be 0..31, a named expression (e.g. 'neutral', 'happy', 'blink', 'alert'), or 'clear', got {index!r}."
                    ) from error
        node = _BlockNode("knex_display_image", fields={"IMAGE_INDEX": idx_str})
        self._current_scope.append(node)
        return self

    def clear_image(self) -> KnexBox:
        """Clear bitmap graphics from the controller LCD."""
        return self.display_image("clear")

    def play_animation(
        self,
        start_frame: int = 0,
        end_frame: int | None = None,
        frame_duration: float = 0.1,
        repeat: int = 1,
    ) -> KnexBox:
        """Sequence a series of bitmap image frames on the LCD screen."""
        return _media.sequence_frame_animation(
            self, start_frame=start_frame, end_frame=end_frame, frame_duration=frame_duration, repeat=repeat
        )

    def show_mascot(self, animated: bool = False, frame_duration: float = 0.12, sound: bool = True) -> KnexBox:
        """Display the official K'NEX Flow Lion feline mascot on the LCD."""
        return _media.sequence_mascot(self, animated=animated, frame_duration=frame_duration, sound=sound)

    def roar(self, sound: bool = True) -> KnexBox:
        """Display the roaring lion mascot frame with open jaws and canine fangs and play realistic roar audio."""
        return _media.sequence_roar(self, sound=sound)

    def stop(self, port: str = "all") -> KnexBox:
        """Stop all motors."""
        node = _BlockNode("knex_stop_motors", fields={"MOTOR": port.strip().lower()})
        self._current_scope.append(node)
        return self

    def stop_all(self) -> KnexBox:
        """Convenience helper to stop all motors."""
        return self.stop("all")

    stop_motors = stop_all
    stop_motor = stop

    def repeat(self, times: int = 3) -> _RepeatContext:
        """Create a bounded repeat block using Python's 'with' statement.

        Example:
            with box.repeat(3):
                box.motor("A", speed=50)
                box.wait(1.0)
                box.motor("A", speed=-50)
                box.wait(1.0)
        """
        return _RepeatContext(self, times)

    def while_loop(self, condition: str, max_iterations: int = 10) -> _WhileContext:
        """Create a bounded while loop block using Python's 'with' statement.

        Example:
            with box.while_loop("distance(1) > 100", max_iterations=5):
                box.motor("A", speed=40)
                box.wait(1.0)
        """
        if not condition or not condition.strip():
            raise ValueError("While condition must not be empty.")
        if max_iterations < 1 or max_iterations > 100:
            raise ValueError("While max iterations must be an integer from 1 to 100.")
        return _WhileContext(self, condition.strip(), max_iterations)

    loop_while = while_loop

    def loop_forever(self) -> _LoopForeverContext:
        """Create an infinite continuous back-edge loop using Python's 'with' statement.

        Emits native bytecode flowchart back-edges (0x80) on the hardware,
        bypassing bounded loop unrolling limits for true continuous autonomous behavior.
        """
        return _LoopForeverContext(self)

    infinite_loop = loop_forever
    loop = loop_forever

    def if_distance(
        self,
        port: int = 2,
        op: str = "<",
        threshold_mm: int = 200,
        comparison: str | None = None,
    ) -> _IfConditionContext:
        """Create a conditional branch on ultrasonic distance (e.g. distance(2) < 200)."""
        operator = comparison if comparison is not None else op
        if port not in (1, 2, 3, 4, 5, 6):
            raise ValueError("Ultrasonic port must be 1, 2, 3, 4, 5, or 6.")
        if operator not in ("<", "<=", ">", ">=", "==", "!="):
            raise ValueError(f"Comparison operator must be <, <=, >, >=, ==, or !=, got {operator}")
        cond_str = f"distance({port}) {operator} {threshold_mm}"
        return _IfConditionContext(self, cond_str)

    def if_button(
        self,
        port: int = 1,
        pressed: bool = True,
    ) -> _IfConditionContext:
        """Create a conditional branch on push button state (active-low: button(P) == 1)."""
        if port not in (1, 2, 3, 4, 5, 6):
            raise ValueError("Button port must be 1, 2, 3, 4, 5, or 6.")
        cond_str = f"button({port}) == {1 if pressed else 0}"
        return _IfConditionContext(self, cond_str)

    def if_condition(self, condition: str) -> _IfConditionContext:
        """Create a conditional branch on any valid condition expression."""
        return _IfConditionContext(self, condition)

    def elif_condition(self, condition: str) -> _ElifConditionContext:
        """Create an else-if branch for the immediately preceding if block."""
        if not self._last_if_context:
            raise ValueError("elif_condition() must be preceded by an if or elif block.")
        return _ElifConditionContext(self, condition, self._last_if_context)

    def else_branch(self) -> _ElseBranchContext:
        """Create an else branch for the immediately preceding if block."""
        if not self._last_if_context:
            raise ValueError("else_branch() must be preceded by an if block.")
        return _ElseBranchContext(self._last_if_context)

    def else_condition(self) -> _ElseBranchContext:
        """Alias for else_branch()."""
        return self.else_branch()

    def repeat_until(self, condition: str, max_iterations: int = 10) -> _RepeatUntilContext:
        """Create a bounded repeat-until loop using Python's 'with' statement.

        Repeats loop body until condition becomes True (or max_iterations is reached).
        """
        return _RepeatUntilContext(self, condition, max_iterations=max_iterations)

    def wait_until(
        self,
        condition: str,
        max_iterations: int = 20,
        check_interval: float = 0.1,
        timeout: float | None = None,
    ) -> KnexBox:
        """Wait until a condition evaluates to true, polling up to max_iterations or timeout.

        Example:
            box.wait_until("button(1) == 1", max_iterations=30)
            box.wait_until("distance(2) < 200", timeout=3.0)
            box.wait_until("distance(2) < 200", max_iterations=50, check_interval=0.05)
        """
        cond_str = str(condition).strip()
        if timeout is not None:
            t_sec = float(timeout)
            if t_sec <= 0:
                raise ValueError("Timeout must be a positive number of seconds.")
            max_iter = min(100, max(1, int(round(t_sec / check_interval))))
            t_var = "__wait_t0"
            self.set_var(t_var, "timer()")
            inv_cond = f"not ({cond_str}) and (timer() - {t_var} < {t_sec:g})"
            wait_node = _BlockNode("knex_wait", fields={"SECONDS": str(check_interval)})
            while_node = _BlockNode(
                "knex_while",
                fields={"CONDITION": inv_cond, "MAX_ITERATIONS": str(max_iter)},
                statements={"DO": [wait_node]},
            )
            self._current_scope.append(while_node)
            return self

        inv_cond = f"not ({cond_str})" if not cond_str.lower().startswith("not ") else cond_str[4:].strip(" ()")
        wait_node = _BlockNode("knex_wait", fields={"SECONDS": str(check_interval)})
        while_node = _BlockNode(
            "knex_while",
            fields={"CONDITION": inv_cond, "MAX_ITERATIONS": str(max_iterations)},
            statements={"DO": [wait_node]},
        )
        self._current_scope.append(while_node)
        return self

    def wait_for_sound_pulse(
        self,
        threshold: float = 70.0,
        poll_interval: float = 0.05,
    ) -> KnexBox:
        """Wait in a tight loop until Port 7 microphone registers sound above threshold (%)."""
        with self.loop_forever():
            with self.if_condition(f"mic() > {float(threshold)}"):
                self.break_loop()
            self.wait(poll_interval)
        return self

    def wait_for_cadence(
        self,
        threshold: float = 70.0,
        window_sec: float = 0.7,
        debounce_sec: float = 0.08,
        result_var: str = "pulses",
        poll_interval: float = 0.005,
    ) -> KnexBox:
        """Lower standalone acoustic cadence (burst/pulse counting) detection logic.

        Monitors Port 7 onboard microphone (mic()) for acoustic claps/bursts:
        - Waits until first sound pulse exceeds threshold (default 70%).
        - Debounces for debounce_sec (default 0.08s = 80ms) to reject reverberation
          while remaining responsive to fast natural double-claps (120-180ms).
        - Records start time and checks for a second pulse within window_sec (default 0.7s = 700ms).
        - If a second pulse occurs within the window, increments pulses to 2 and debounces.
        - Stores the detected count (1 for single clap, 2 for double clap) in result_var.
        """
        # 1. Wait for pulse 1
        with self.loop_forever():
            with self.if_condition(f"mic() > {float(threshold)}"):
                self.break_loop()
            self.wait(0.01)

        # 2. Record pulse 1 and debounce
        t_var = f"__{result_var}_t0"
        self.set_var(t_var, "timer()")
        self.set_var(result_var, 1)
        self.wait(debounce_sec)

        # 3. Check for pulse 2 within window_sec
        with self.loop_forever():
            with self.if_condition(f"timer() - {t_var} >= {float(window_sec)}"):
                self.break_loop()
            with self.if_condition(f"mic() > {float(threshold)}"):
                self.set_var(result_var, 2)
                self.wait(debounce_sec)
                self.break_loop()
            self.wait(poll_interval)

        return self

    def for_range(
        self,
        var_name: str,
        start: int,
        stop: int,
        step: int = 1,
    ) -> _ForRangeContext:
        """Create a bounded numeric for loop with an index variable using Python's 'with' statement.

        Example:
            with box.for_range("i", 1, 5, step=1):
                box.motor("A", speed=30)
                box.wait(0.5)
        """
        return _ForRangeContext(self, var_name, start, stop, step)

    def switch(self, expr: str) -> _SwitchContext:
        """Create a switch/case/default multi-branch control block using Python's 'with' statement.

        Example:
            with box.switch("state") as sw:
                with sw.case(1):
                    box.motor("A", speed=30)
                with sw.case(2, 3):
                    box.motor("A", speed=60)
                with sw.case_range(4, 8):
                    box.motor("A", speed=90)
                with sw.default():
                    box.stop("all")
        """
        return _SwitchContext(self, expr)

    switch_case = switch

    # -------------------------------------------------------------------------
    # High-Level Educational Robotics Navigation & Closed-Loop Line Following
    # -------------------------------------------------------------------------

    def drive_distance(
        self,
        cm: float,
        speed: int = 50,
        direction: str = "forward",
        left_motor: str = "A",
        right_motor: str = "B",
        wheel_diameter_mm: float = 54.0,
    ) -> KnexBox:
        """Drive forward or backward by an exact linear distance in centimeters."""
        return _kinematics.drive_distance(
            self,
            cm=cm,
            speed=speed,
            direction=direction,
            left_motor=left_motor,
            right_motor=right_motor,
            wheel_diameter_mm=wheel_diameter_mm,
        )

    def turn_degrees(
        self,
        degrees: float,
        speed: int = 40,
        direction: str = "right",
        left_motor: str = "A",
        right_motor: str = "B",
        track_width_mm: float = 135.0,
        wheel_diameter_mm: float = 54.0,
    ) -> KnexBox:
        """Perform a differential in-place spin turn by an angle in degrees."""
        return _kinematics.turn_degrees(
            self,
            degrees=degrees,
            speed=speed,
            direction=direction,
            left_motor=left_motor,
            right_motor=right_motor,
            track_width_mm=track_width_mm,
            wheel_diameter_mm=wheel_diameter_mm,
        )

    def pivot_turn(
        self,
        degrees: float,
        speed: int = 40,
        direction: str = "right",
        pivot_on: str = "right",
        left_motor: str = "A",
        right_motor: str = "B",
        track_width_mm: float = 135.0,
        wheel_diameter_mm: float = 54.0,
    ) -> KnexBox:
        """Perform a single-wheel pivot turn by pivoting on one locked wheel."""
        return _kinematics.pivot_turn(
            self,
            degrees=degrees,
            speed=speed,
            direction=direction,
            pivot_on=pivot_on,
            left_motor=left_motor,
            right_motor=right_motor,
            track_width_mm=track_width_mm,
            wheel_diameter_mm=wheel_diameter_mm,
        )

    def steer(
        self,
        turn_ratio: float,
        speed: int = 50,
        rotations: float | None = None,
        left_motor: str = "A",
        right_motor: str = "B",
    ) -> KnexBox:
        """Drive with a curvature steering ratio from -100 (hard left) to +100 (hard right)."""
        return _kinematics.steer(
            self,
            turn_ratio=turn_ratio,
            speed=speed,
            rotations=rotations,
            left_motor=left_motor,
            right_motor=right_motor,
        )

    def navigate_to(
        self,
        x_cm: float,
        y_cm: float,
        speed: int = 40,
        turn_speed: int = 35,
        left_motor: str = "A",
        right_motor: str = "B",
        wheel_diameter_mm: float = 54.0,
        track_width_mm: float = 135.0,
        current_pose: tuple[float, float, float] = (0.0, 0.0, 0.0),
    ) -> KnexBox:
        """Navigate to coordinate (x_cm, y_cm) from starting pose (x, y, theta_deg)."""
        from .navigation import plan_waypoint_maneuvers
        maneuvers = plan_waypoint_maneuvers([(x_cm, y_cm)], start_pose=current_pose)
        for action, val in maneuvers:
            if action == "turn":
                direction = "right" if val >= 0 else "left"
                self.turn_degrees(
                    abs(val),
                    speed=turn_speed,
                    direction=direction,
                    left_motor=left_motor,
                    right_motor=right_motor,
                    track_width_mm=track_width_mm,
                    wheel_diameter_mm=wheel_diameter_mm,
                )
            elif action == "drive":
                self.drive_distance(
                    val,
                    speed=speed,
                    direction="forward",
                    left_motor=left_motor,
                    right_motor=right_motor,
                    wheel_diameter_mm=wheel_diameter_mm,
                )
        return self

    def follow_path(
        self,
        points: list[tuple[float, float]],
        speed: int = 40,
        turn_speed: int = 35,
        left_motor: str = "A",
        right_motor: str = "B",
        wheel_diameter_mm: float = 54.0,
        track_width_mm: float = 135.0,
        start_pose: tuple[float, float, float] = (0.0, 0.0, 0.0),
    ) -> KnexBox:
        """Execute a multi-waypoint path through an ordered list of (x_cm, y_cm) coordinates."""
        from .navigation import plan_waypoint_maneuvers
        maneuvers = plan_waypoint_maneuvers(points, start_pose=start_pose)
        for action, val in maneuvers:
            if action == "turn":
                direction = "right" if val >= 0 else "left"
                self.turn_degrees(
                    abs(val),
                    speed=turn_speed,
                    direction=direction,
                    left_motor=left_motor,
                    right_motor=right_motor,
                    track_width_mm=track_width_mm,
                    wheel_diameter_mm=wheel_diameter_mm,
                )
            elif action == "drive":
                self.drive_distance(
                    val,
                    speed=speed,
                    direction="forward",
                    left_motor=left_motor,
                    right_motor=right_motor,
                    wheel_diameter_mm=wheel_diameter_mm,
                )
        return self

    def line_follower(
        self,
        left_sensor_port: int = 3,
        right_sensor_port: int = 4,
        threshold: int = 50,
        base_speed: int = 40,
        turn_speed: int = 20,
        max_iterations: int = 15,
        check_interval: float = 0.05,
        left_motor: str = "A",
        right_motor: str = "B",
        sensor_type: str = "light",
        *,
        left_channel: str | None = None,
        right_channel: str | None = None,
        enable_led: bool = False,
        gain: int | str | None = None,
    ) -> KnexBox:
        """Autonomous closed-loop line following state machine using the Light/Colour sensor."""
        return _kinematics.line_follower(
            self,
            left_sensor_port=left_sensor_port,
            right_sensor_port=right_sensor_port,
            threshold=threshold,
            base_speed=base_speed,
            turn_speed=turn_speed,
            max_iterations=max_iterations,
            check_interval=check_interval,
            left_motor=left_motor,
            right_motor=right_motor,
            sensor_type=sensor_type,
            left_channel=left_channel,
            right_channel=right_channel,
            enable_led=enable_led,
            gain=gain,
        )

    follow_line = line_follower
    line_follow = line_follower

    def wall_follower(
        self,
        distance_port: int = 2,
        target_distance_mm: float = 200.0,
        tolerance_mm: float = 40.0,
        base_speed: int = 40,
        left_motor: str = "A",
        right_motor: str = "B",
        max_iterations: int = 15,
        check_interval: float = 0.05,
    ) -> KnexBox:
        """Autonomous ultrasonic wall-following state machine."""
        return _kinematics.wall_follower(
            self,
            distance_port=distance_port,
            target_distance_mm=target_distance_mm,
            tolerance_mm=tolerance_mm,
            base_speed=base_speed,
            left_motor=left_motor,
            right_motor=right_motor,
            max_iterations=max_iterations,
            check_interval=check_interval,
        )

    def obstacle_avoidance(
        self,
        distance_port: int = 2,
        stop_distance_mm: float = 180.0,
        speed: int = 50,
        backup_cm: float = 12.0,
        turn_degrees: float = 90.0,
        max_iterations: int = 20,
        left_motor: str = "A",
        right_motor: str = "B",
    ) -> KnexBox:
        """Autonomous reactive obstacle avoidance navigation state machine."""
        return _kinematics.obstacle_avoidance(
            self,
            distance_port=distance_port,
            stop_distance_mm=stop_distance_mm,
            speed=speed,
            backup_cm=backup_cm,
            turn_degrees=turn_degrees,
            max_iterations=max_iterations,
            left_motor=left_motor,
            right_motor=right_motor,
        )

    def break_loop(self) -> KnexBox:
        """Break out of the current enclosing loop."""
        node = _BlockNode("knex_loop_break")
        self._current_scope.append(node)
        return self

    def continue_loop(self) -> KnexBox:
        """Continue to the next iteration of the current enclosing loop."""
        node = _BlockNode("knex_loop_continue")
        self._current_scope.append(node)
        return self

    def set_var(self, name: str, value: str | int | float) -> KnexBox:
        """Assign a numeric value or expression to a runtime variable (Opcode 0x0D MAKE).

        Args:
            name: Variable identifier (letters, digits, underscores, max 32 chars).
            value: Number (int/float), variable name, arithmetic expression,
                   math built-in (abs, min, max, clamp, %), or sensor read
                   (e.g. 0, "count + 1", "abs(speed)", "min(a, b)", "val % 5", "distance(2) - 50").
        """
        clean_name = str(name).strip()
        if not re.fullmatch(r"[a-zA-Z_][a-zA-Z0-9_]{0,31}", clean_name):
            raise ValueError(
                f"Variable name '{name}' must start with a letter/underscore and contain at most 32 alphanumeric characters."
            )
        val_str = str(value).strip()

        # Modulo lowering: a % b
        m_mod = re.fullmatch(r"(.+?)\s*%\s*(.+)", val_str)
        if m_mod:
            a_raw = m_mod.group(1).strip()
            b_raw = m_mod.group(2).strip()
            try:
                fa = float(a_raw)
                fb = float(b_raw)
                if fb == 0:
                    raise ValueError("Modulo by zero is not allowed.")
                mod_res = fa % fb
                node = _BlockNode(
                    "knex_variable_set",
                    fields={"NAME": clean_name, "VALUE": f"{int(mod_res) if mod_res.is_integer() else mod_res:g}"},
                )
                self._current_scope.append(node)
                return self
            except ValueError as e:
                if str(e) == "Modulo by zero is not allowed.":
                    raise
                self.set_var(clean_name, a_raw)
                with self.while_loop(f"{clean_name} >= {b_raw}", max_iterations=100):
                    self.set_var(clean_name, f"{clean_name} - {b_raw}")
                return self

        # abs(expr)
        m_abs = re.fullmatch(r"abs\s*\(\s*(.+?)\s*\)", val_str, re.IGNORECASE)
        if m_abs:
            arg = m_abs.group(1).strip()
            try:
                f_arg = float(arg)
                val_abs = abs(f_arg)
                node = _BlockNode(
                    "knex_variable_set",
                    fields={"NAME": clean_name, "VALUE": f"{int(val_abs) if val_abs.is_integer() else val_abs:g}"},
                )
                self._current_scope.append(node)
                return self
            except ValueError:
                self.set_var(clean_name, arg)
                with self.if_condition(f"{clean_name} < 0"):
                    self.set_var(clean_name, f"0 - {clean_name}")
                return self

        # min(a, b)
        m_min = re.fullmatch(r"min\s*\(\s*(.+?)\s*,\s*(.+?)\s*\)", val_str, re.IGNORECASE)
        if m_min:
            a_raw = m_min.group(1).strip()
            b_raw = m_min.group(2).strip()
            try:
                fa = float(a_raw)
                fb = float(b_raw)
                val_min = min(fa, fb)
                node = _BlockNode(
                    "knex_variable_set",
                    fields={"NAME": clean_name, "VALUE": f"{int(val_min) if val_min.is_integer() else val_min:g}"},
                )
                self._current_scope.append(node)
                return self
            except ValueError:
                self.set_var(clean_name, a_raw)
                with self.if_condition(f"{b_raw} < {clean_name}"):
                    self.set_var(clean_name, b_raw)
                return self

        # max(a, b)
        m_max = re.fullmatch(r"max\s*\(\s*(.+?)\s*,\s*(.+?)\s*\)", val_str, re.IGNORECASE)
        if m_max:
            a_raw = m_max.group(1).strip()
            b_raw = m_max.group(2).strip()
            try:
                fa = float(a_raw)
                fb = float(b_raw)
                val_max = max(fa, fb)
                node = _BlockNode(
                    "knex_variable_set",
                    fields={"NAME": clean_name, "VALUE": f"{int(val_max) if val_max.is_integer() else val_max:g}"},
                )
                self._current_scope.append(node)
                return self
            except ValueError:
                self.set_var(clean_name, a_raw)
                with self.if_condition(f"{b_raw} > {clean_name}"):
                    self.set_var(clean_name, b_raw)
                return self

        # clamp(val, low, high)
        m_clamp = re.fullmatch(r"clamp\s*\(\s*(.+?)\s*,\s*(.+?)\s*,\s*(.+?)\s*\)", val_str, re.IGNORECASE)
        if m_clamp:
            v_raw = m_clamp.group(1).strip()
            l_raw = m_clamp.group(2).strip()
            h_raw = m_clamp.group(3).strip()
            try:
                fv = float(v_raw)
                fl = float(l_raw)
                fh = float(h_raw)
                val_clamp = min(max(fv, fl), fh)
                node = _BlockNode(
                    "knex_variable_set",
                    fields={"NAME": clean_name, "VALUE": f"{int(val_clamp) if val_clamp.is_integer() else val_clamp:g}"},
                )
                self._current_scope.append(node)
                return self
            except ValueError:
                self.set_var(clean_name, v_raw)
                with self.if_condition(f"{clean_name} < {l_raw}"):
                    self.set_var(clean_name, l_raw)
                with self.if_condition(f"{clean_name} > {h_raw}"):
                    self.set_var(clean_name, h_raw)
                return self

        # sin(expr) / cos(expr)
        m_trig = re.fullmatch(r"(sin|cos)\s*\(\s*(.+?)\s*\)", val_str, re.IGNORECASE)
        if m_trig:
            fn_name = m_trig.group(1).lower()
            arg_raw = m_trig.group(2).strip()
            try:
                f_arg = float(arg_raw)
                rad = math.radians(f_arg)
                val_trig = round(math.sin(rad) if fn_name == "sin" else math.cos(rad), 6)
                if val_trig == 0.0:
                    val_trig = 0.0
                node = _BlockNode(
                    "knex_variable_set",
                    fields={"NAME": clean_name, "VALUE": f"{int(val_trig) if val_trig.is_integer() else val_trig:g}"},
                )
                self._current_scope.append(node)
                return self
            except ValueError:
                lut_angles = [0, 30, 45, 60, 90, 120, 150, 180, 270]

                def _emit_trig_tree(low_idx: int, high_idx: int) -> None:
                    if low_idx == high_idx:
                        deg = lut_angles[low_idx]
                        rad = math.radians(deg)
                        t_val = round(math.sin(rad) if fn_name == "sin" else math.cos(rad), 4)
                        if t_val == 0.0:
                            t_val = 0.0
                        val_fmt = f"{int(t_val) if t_val.is_integer() else t_val:g}"
                        self._current_scope.append(
                            _BlockNode("knex_variable_set", fields={"NAME": clean_name, "VALUE": val_fmt})
                        )
                        return
                    mid_idx = (low_idx + high_idx) // 2
                    threshold = round((lut_angles[mid_idx] + lut_angles[mid_idx + 1]) / 2)
                    with self.if_condition(f"{arg_raw} <= {threshold}"):
                        _emit_trig_tree(low_idx, mid_idx)
                    with self.else_branch():
                        _emit_trig_tree(mid_idx + 1, high_idx)

                _emit_trig_tree(0, len(lut_angles) - 1)
                return self

        # sqrt(expr)
        m_sqrt = re.fullmatch(r"sqrt\s*\(\s*(.+?)\s*\)", val_str, re.IGNORECASE)
        if m_sqrt:
            arg_raw = m_sqrt.group(1).strip()
            try:
                f_arg = float(arg_raw)
                if f_arg < 0:
                    raise ValueError("sqrt() domain error: argument must be non-negative.")
                val_sqrt = round(math.sqrt(f_arg), 6)
                node = _BlockNode(
                    "knex_variable_set",
                    fields={"NAME": clean_name, "VALUE": f"{int(val_sqrt) if val_sqrt.is_integer() else val_sqrt:g}"},
                )
                self._current_scope.append(node)
                return self
            except ValueError as err:
                if "domain error" in str(err):
                    raise
                if re.fullmatch(r"[A-Za-z_][A-Za-z0-9_]*", arg_raw) and arg_raw.lower() != clean_name.lower():
                    s_var = arg_raw
                else:
                    s_var = "_math_tmp"
                    self.set_var(s_var, arg_raw)
                with self.if_condition(f"{s_var} <= 0"):
                    self.set_var(clean_name, 0)
                with self.else_branch():
                    with self.if_condition(f"{s_var} <= 100"):
                        self.set_var(clean_name, f"({s_var} * 0.5) + 0.5")
                    with self.else_branch():
                        self.set_var(clean_name, f"({s_var} * 0.05) + 10")
                    for _ in range(4):
                        self.set_var(clean_name, f"0.5 * ({clean_name} + ({s_var} / {clean_name}))")
                return self

        # log2(expr)
        m_log2 = re.fullmatch(r"log2\s*\(\s*(.+?)\s*\)", val_str, re.IGNORECASE)
        if m_log2:
            arg_raw = m_log2.group(1).strip()
            try:
                f_arg = float(arg_raw)
                if f_arg <= 0:
                    raise ValueError("log2() domain error: argument must be positive.")
                val_log2 = round(math.log2(f_arg), 6)
                if val_log2 == 0.0:
                    val_log2 = 0.0
                node = _BlockNode(
                    "knex_variable_set",
                    fields={"NAME": clean_name, "VALUE": f"{int(val_log2) if val_log2.is_integer() else val_log2:g}"},
                )
                self._current_scope.append(node)
                return self
            except ValueError as err:
                if "domain error" in str(err):
                    raise
                self.set_var("_math_tmp", arg_raw)
                self.set_var(clean_name, 0)
                for thresh, scale, shift in (
                    (256, 0.00390625, 8),
                    (16, 0.0625, 4),
                    (4, 0.25, 2),
                    (2, 0.5, 1),
                ):
                    with self.if_condition(f"_math_tmp >= {thresh}"):
                        self.set_var("_math_tmp", f"_math_tmp * {scale}")
                        self.set_var(clean_name, f"{clean_name} + {shift}")
                self.set_var(clean_name, f"{clean_name} + ((3 * (_math_tmp - 1)) / (_math_tmp + 1))")
                return self

        # pow(base, exp)
        m_pow = re.fullmatch(r"pow\s*\(\s*(.+?)\s*,\s*(.+?)\s*\)", val_str, re.IGNORECASE)
        if m_pow:
            b_raw = m_pow.group(1).strip()
            e_raw = m_pow.group(2).strip()

            def _pow_rpn_expr(b_var: str, exp_int: int) -> str:
                if exp_int <= 0:
                    return "1"
                if exp_int == 1:
                    return b_var
                if exp_int == 2:
                    return f"{b_var} * {b_var}"
                if exp_int == 3:
                    return f"({b_var} * {b_var}) * {b_var}"
                if exp_int == 4:
                    return f"({b_var} * {b_var}) * ({b_var} * {b_var})"
                if exp_int == 5:
                    return f"(({b_var} * {b_var}) * ({b_var} * {b_var})) * {b_var}"
                if exp_int == 6:
                    return f"(({b_var} * {b_var}) * {b_var}) * (({b_var} * {b_var}) * {b_var})"
                if exp_int == 7:
                    return f"((({b_var} * {b_var}) * ({b_var} * {b_var})) * ({b_var} * {b_var})) * {b_var}"
                return f"(({b_var} * {b_var}) * ({b_var} * {b_var})) * (({b_var} * {b_var}) * ({b_var} * {b_var}))"

            try:
                fb = float(b_raw)
                fe = float(e_raw)
                val_pow = round(math.pow(fb, fe), 6)
                node = _BlockNode(
                    "knex_variable_set",
                    fields={"NAME": clean_name, "VALUE": f"{int(val_pow) if val_pow.is_integer() else val_pow:g}"},
                )
                self._current_scope.append(node)
                return self
            except ValueError:
                pass

            try:
                fe_const = float(e_raw)
                if not fe_const.is_integer() or not 0 <= int(fe_const) <= 8:
                    raise ValueError("pow() constant exponent with runtime base must be an integer from 0 to 8.")
                exp_int = int(fe_const)
                if re.fullmatch(r"[A-Za-z_][A-Za-z0-9_]*", b_raw):
                    self.set_var(clean_name, _pow_rpn_expr(b_raw, exp_int))
                else:
                    self.set_var(clean_name, b_raw)
                    self.set_var(clean_name, _pow_rpn_expr(clean_name, exp_int))
                return self
            except ValueError as err:
                if "must be an integer from 0 to 8" in str(err):
                    raise
                if re.fullmatch(r"[A-Za-z_][A-Za-z0-9_]*", b_raw) and b_raw.lower() != clean_name.lower():
                    b_var = b_raw
                else:
                    b_var = "_math_tmp"
                    self.set_var(b_var, b_raw)

                def _emit_pow_tree(low_exp: int, high_exp: int) -> None:
                    if low_exp == high_exp:
                        self._current_scope.append(
                            _BlockNode(
                                "knex_variable_set",
                                fields={"NAME": clean_name, "VALUE": _pow_rpn_expr(b_var, low_exp)},
                            )
                        )
                        return
                    mid_exp = (low_exp + high_exp) // 2
                    with self.if_condition(f"{e_raw} <= {mid_exp}"):
                        _emit_pow_tree(low_exp, mid_exp)
                    with self.else_branch():
                        _emit_pow_tree(mid_exp + 1, high_exp)

                _emit_pow_tree(0, 8)
                return self

        node = _BlockNode(
            "knex_variable_set",
            fields={"NAME": clean_name, "VALUE": val_str},
        )
        self._current_scope.append(node)
        return self

    assign = set_var

    def set_abs(self, name: str, source: str | int | float) -> KnexBox:
        """Assign absolute value of source to variable name."""
        return self.set_var(name, f"abs({source})")

    def set_sqrt(self, name: str, source: str | int | float) -> KnexBox:
        """Assign square root of source to variable name via Heron's method."""
        return self.set_var(name, f"sqrt({source})")

    def set_log2(self, name: str, source: str | int | float) -> KnexBox:
        """Assign base-2 logarithm of source to variable name."""
        return self.set_var(name, f"log2({source})")

    def set_pow(self, name: str, base: str | int | float, exp: str | int | float) -> KnexBox:
        """Assign base raised to integer power exp (0..8) to variable name."""
        return self.set_var(name, f"pow({base}, {exp})")

    def set_sin(self, name: str, angle: str | int | float) -> KnexBox:
        """Assign sine of angle (in degrees) to variable name."""
        return self.set_var(name, f"sin({angle})")

    def set_cos(self, name: str, angle: str | int | float) -> KnexBox:
        """Assign cosine of angle (in degrees) to variable name."""
        return self.set_var(name, f"cos({angle})")

    def set_min(self, name: str, a: str | int | float, b: str | int | float) -> KnexBox:
        """Assign minimum of a and b to variable name."""
        return self.set_var(name, f"min({a}, {b})")

    def set_max(self, name: str, a: str | int | float, b: str | int | float) -> KnexBox:
        """Assign maximum of a and b to variable name."""
        return self.set_var(name, f"max({a}, {b})")

    def set_clamp(self, name: str, val: str | int | float, low: str | int | float, high: str | int | float) -> KnexBox:
        """Assign clamped value (between low and high) to variable name."""
        return self.set_var(name, f"clamp({val}, {low}, {high})")

    def set_modulo(self, name: str, a: str | int | float, b: str | int | float) -> KnexBox:
        """Assign modulo (a % b) to variable name."""
        return self.set_var(name, f"{a} % {b}")

    def inc_var(self, name: str, step: int | float = 1) -> KnexBox:
        """Increment a variable by step (defaults to 1)."""
        clean_name = str(name).strip()
        if step >= 0:
            expr = f"{clean_name} + {step}"
        else:
            expr = f"{clean_name} - {abs(step)}"
        return self.set_var(clean_name, expr)

    def dec_var(self, name: str, step: int | float = 1) -> KnexBox:
        """Decrement a variable by step (defaults to 1)."""
        clean_name = str(name).strip()
        if step >= 0:
            expr = f"{clean_name} - {step}"
        else:
            expr = f"{clean_name} + {abs(step)}"
        return self.set_var(clean_name, expr)

    def array_decl(self, name: str, size: int) -> KnexBox:
        """Declare a fixed-size array sharing the controller's scalar variable slots."""
        clean_name = str(name).strip()
        if not re.fullmatch(r"[a-zA-Z_][a-zA-Z0-9_]{0,31}", clean_name):
            raise ValueError(f"Array name '{name}' must start with a letter/underscore and contain at most 32 alphanumeric characters.")
        if size < 1 or size > 64:
            raise ValueError("Array size must be between 1 and 64.")
        node = _BlockNode(
            "knex_array_decl",
            fields={"NAME": clean_name, "SIZE": str(size)},
        )
        self._current_scope.append(node)
        return self

    def array_set(self, name: str, index: int, value: int | float | str) -> KnexBox:
        """Assign a value to an array element at a constant index."""
        clean_name = str(name).strip()
        if index < 0 or index > 63:
            raise ValueError("Array index must be between 0 and 63.")
        node = _BlockNode(
            "knex_array_set",
            fields={"NAME": clean_name, "INDEX": str(index), "VALUE": str(value).strip()},
        )
        self._current_scope.append(node)
        return self

    def array_get(self, name: str, index: int) -> str:
        """Return an array access expression string (e.g. 'scores[0]')."""
        return f"{name}[{index}]"

    def if_var(
        self,
        name: str,
        op: str = "==",
        value: str | int | float = 0,
    ) -> _IfConditionContext:
        """Create a conditional branch comparing a runtime variable.

        Example:
            with box.if_var("count", ">=", 5):
                box.set_var("count", 0)
        """
        clean_name = str(name).strip()
        if not re.fullmatch(r"[a-zA-Z_][a-zA-Z0-9_]{0,31}", clean_name):
            raise ValueError(
                f"Variable name '{name}' must start with a letter/underscore and contain at most 32 alphanumeric characters."
            )
        if op not in ("<", "<=", ">", ">=", "==", "!="):
            raise ValueError(f"Comparison operator must be <, <=, >, >=, ==, or !=, got {op}")
        cond_str = f"{clean_name} {op} {value}"
        return _IfConditionContext(self, cond_str)

    def reset_timer(self, name: str = "timer") -> KnexBox:
        """Reset or initialize a timer variable to the current elapsed seconds (Opcode 0x06 0xFA)."""
        return self.set_var(name, "elapsed_time()")

    def if_timer(
        self,
        timer_name: str = "timer",
        op: str = ">=",
        seconds: int | float = 1.0,
    ) -> _IfConditionContext:
        """Create a conditional branch checking the elapsed time since timer_name was reset.

        Example:
            box.reset_timer("t1")
            with box.loop_forever():
                with box.if_timer("t1", ">=", 2.5):
                    box.beep(880, 0.2)
                    box.reset_timer("t1")
        """
        clean_timer = str(timer_name).strip()
        if not re.fullmatch(r"[a-zA-Z_][a-zA-Z0-9_]{0,31}", clean_timer):
            raise ValueError(
                f"Timer variable name '{timer_name}' must start with a letter/underscore and contain at most 32 alphanumeric characters."
            )
        if op not in ("<", "<=", ">", ">=", "==", "!="):
            raise ValueError(f"Comparison operator must be <, <=, >, >=, ==, or !=, got {op}")
        cond_str = f"elapsed_time() - {clean_timer} {op} {seconds}"
        return _IfConditionContext(self, cond_str)

    def set_random(
        self,
        name: str,
        min_val: int | float = 0,
        max_val: int | float = 1,
    ) -> KnexBox:
        """Assign a random value to a variable using the PIC microcontroller's PRNG (Opcode 0x06 0xFB).

        Args:
            name: Variable identifier.
            min_val: Minimum range value (default 0).
            max_val: Maximum range value (default 1).
        """
        clean_name = str(name).strip()
        if min_val == 0 and max_val == 1:
            expr = "random()"
        else:
            span = max_val - min_val
            expr = f"{min_val} + (random() * {span})"
        return self.set_var(clean_name, expr)

    def if_random(self, prob: float = 0.5) -> _IfConditionContext:
        """Create a random branch with probability prob (0.0 to 1.0).

        Example:
            with box.if_random(prob=0.3):  # 30% chance
                box.motor("A", speed=30, rotations=1)
            with box.else_branch():        # 70% chance
                box.motor("B", speed=30, rotations=1)
        """
        if not 0.0 <= prob <= 1.0:
            raise ValueError("Probability must be between 0.0 and 1.0.")
        return _IfConditionContext(self, f"random() < {prob}")

    @staticmethod
    def elapsed_time() -> str:
        """Return the expression token for PIC runtime elapsed time in seconds."""
        return "elapsed_time()"

    @staticmethod
    def random() -> str:
        """Return the expression token for PIC runtime pseudorandom float in [0, 1)."""
        return "random()"

    @staticmethod
    def mic() -> str:
        """Return the expression token for the onboard microphone reading."""
        return "mic()"

    @staticmethod
    def sound_sensor(port: int = 1) -> str:
        """Return the expression token for sound level on port 1..6 (or 7 for onboard mic)."""
        return f"sound({port})"

    @staticmethod
    def light_sensor(port: int = 1, chip: int = 0) -> str:
        """Return the expression token for light sensor on port 1..6 (chip 0 or 1)."""
        return f"light{chip + 1}({port})"

    @staticmethod
    def light_difference(port: int = 1) -> str:
        """Return the expression token for absolute light difference on port 1..6."""
        return f"light_diff({port})"

    @staticmethod
    def motor_speed_sensor(motor: str = "A") -> str:
        """Return the expression token for motor current speed (A, B, C, D)."""
        return f"motor_speed('{motor.upper()}')"

    @staticmethod
    def motor_direction_sensor(motor: str = "A") -> str:
        """Return the expression token for motor current direction (A, B, C, D: 1=fwd, -1=rev, 0=stop)."""
        return f"motor_dir('{motor.upper()}')"

    @staticmethod
    def output_color_sensor(output: int = 0) -> str:
        """Return the expression token for TriLED output color index (0 or 1)."""
        return f"output_color({output})"

    def if_sound(
        self,
        port: int = 7,
        op: str = ">",
        threshold: int | float = 50,
    ) -> _IfConditionContext:
        """Create a conditional branch on sound/mic level (port 1-6 or 7 for onboard mic)."""
        if op not in ("<", "<=", ">", ">=", "==", "!="):
            raise ValueError(f"Comparison operator must be <, <=, >, >=, ==, or !=, got {op}")
        if port == 7:
            cond = f"mic() {op} {threshold}"
        else:
            cond = f"sound({port}) {op} {threshold}"
        return _IfConditionContext(self, cond)

    def if_light(
        self,
        port: int = 1,
        op: str = ">",
        threshold: int | float = 50,
        chip: int = 0,
    ) -> _IfConditionContext:
        """Create a conditional branch on light sensor reading (chip 0 or 1)."""
        if op not in ("<", "<=", ">", ">=", "==", "!="):
            raise ValueError(f"Comparison operator must be <, <=, >, >=, ==, or !=, got {op}")
        token = "light1" if chip == 0 else "light2"
        return _IfConditionContext(self, f"{token}({port}) {op} {threshold}")

    def if_light_diff(
        self,
        port: int = 1,
        op: str = ">",
        threshold: int | float = 10,
    ) -> _IfConditionContext:
        """Create a conditional branch on light difference |Light1 - Light2| on port 1..6."""
        if op not in ("<", "<=", ">", ">=", "==", "!="):
            raise ValueError(f"Comparison operator must be <, <=, >, >=, ==, or !=, got {op}")
        return _IfConditionContext(self, f"light_diff({port}) {op} {threshold}")

    def if_color(
        self,
        port: int = 1,
        op: str = "==",
        color: int = 1,
        chip: int = 0,
    ) -> _IfConditionContext:
        """Create a conditional branch on Go Colour sensor reading (chip 0 or 1)."""
        if op not in ("<", "<=", ">", ">=", "==", "!="):
            raise ValueError(f"Comparison operator must be <, <=, >, >=, ==, or !=, got {op}")
        token = "color1" if chip == 0 else "color2"
        return _IfConditionContext(self, f"{token}({port}) {op} {color}")

    def if_motor_speed(
        self,
        motor: str = "A",
        op: str = ">",
        speed: int | float = 0,
    ) -> _IfConditionContext:
        """Create a conditional branch on motor current command speed (A..D)."""
        if op not in ("<", "<=", ">", ">=", "==", "!="):
            raise ValueError(f"Comparison operator must be <, <=, >, >=, ==, or !=, got {op}")
        return _IfConditionContext(self, f"motor_speed('{motor.upper()}') {op} {speed}")

    def if_motor_direction(
        self,
        motor: str = "A",
        op: str = "==",
        direction: int = 1,
    ) -> _IfConditionContext:
        """Create a conditional branch on motor current direction (1=fwd, -1=rev, 0=stop)."""
        if op not in ("<", "<=", ">", ">=", "==", "!="):
            raise ValueError(f"Comparison operator must be <, <=, >, >=, ==, or !=, got {op}")
        return _IfConditionContext(self, f"motor_dir('{motor.upper()}') {op} {direction}")

    def if_output_color(
        self,
        output: int = 0,
        op: str = "==",
        color: int = 4,
    ) -> _IfConditionContext:
        """Create a conditional branch on TriLED output color index (0 or 1)."""
        if op not in ("<", "<=", ">", ">=", "==", "!="):
            raise ValueError(f"Comparison operator must be <, <=, >, >=, ==, or !=, got {op}")
        return _IfConditionContext(self, f"output_color({output}) {op} {color}")

    def procedure(self, name: str, *params: str) -> _ProcedureContext:
        """Define a named procedure using Python's 'with' statement.

        Supports optional parameters that callers can pass arguments to.

        Example:
            with box.procedure("patrol_step", "speed", "duration"):
                box.if_var("speed", ">", 50)
                box.motor("A", speed=50)

            box.call("patrol_step", speed=70, duration=1.5)
            # or positional:
            box.call("patrol_step", 70, 1.5)
        """
        return _ProcedureContext(self, name, params)

    def_procedure = procedure

    def call(self, name: str, *args: Any, times: int = 1, **kwargs: Any) -> KnexBox:
        """Call a named procedure (optionally repeated 1 to 100 times), passing arguments to parameters.

        Args:
            name: Name of the procedure to invoke.
            *args: Positional argument values corresponding to declared parameters.
            times: Repeat count (1 to 100).
            **kwargs: Parameter name and value pairs to assign before calling the procedure.
        """
        clean_name = name.strip()
        if not re.match(r"^[A-Za-z_][A-Za-z0-9_]{0,31}$", clean_name):
            raise ValueError(
                "Procedure names must start with a letter or underscore and contain at most 32 letters, digits, or underscores."
            )
        if times < 1 or times > 100:
            raise ValueError("Procedure call count must be an integer from 1 to 100.")

        declared_params = self._procedure_params.get(clean_name, [])
        call_args: dict[str, Any] = {}

        if args:
            if not declared_params:
                raise TypeError(
                    f"Procedure '{clean_name}' was not defined with positional parameters; use keyword arguments."
                )
            if len(args) > len(declared_params):
                raise TypeError(
                    f"Procedure '{clean_name}' expects at most {len(declared_params)} positional arguments, got {len(args)}."
                )
            for p_name, arg_val in zip(declared_params, args):
                call_args[p_name] = arg_val

        for k, v in kwargs.items():
            call_args[k.strip().lower()] = v

        # Emit variable assignments for all passed parameters before invoking procedure
        for p_name, p_val in call_args.items():
            self.set_var(p_name, p_val)

        fields = {"NAME": clean_name}
        if times != 1:
            fields["TIMES"] = str(times)
        self._current_scope.append(_BlockNode("knex_procedure_call", fields=fields))
        return self

    call_procedure = call

    def return_procedure(self) -> KnexBox:
        """Exit from the current procedure immediately (emits return opcode 0x06)."""
        self._current_scope.append(_BlockNode("knex_procedure_return"))
        return self

    ret = return_procedure

    def thread(self, name: str | None = None) -> _ThreadContext:
        """Define a concurrent background thread executing in parallel with the main thread.

        Example:
            with box.thread("lights"):
                with box.loop_forever():
                    box.set_output(0, "red")
                    box.wait(0.5)
                    box.set_output(0, "green")
                    box.wait(0.5)
        """
        return _ThreadContext(self, name)

    start_thread = thread
    def_thread = thread

    def stop_thread(self) -> KnexBox:
        """Halt only the current thread, allowing other concurrent threads to continue running (Opcode 0x03)."""
        self._current_scope.append(_BlockNode("knex_stop_thread"))
        return self

    def wait_for_thread(self, name: str, timeout: float | None = None) -> KnexBox:
        """Pause the calling thread until the specified background thread finishes execution."""
        clean_name = str(name).strip()
        if not re.match(r"^[A-Za-z_][A-Za-z0-9_]{0,31}$", clean_name):
            raise ValueError("Thread name must start with a letter or underscore and contain at most 32 characters.")
        fields = {"NAME": clean_name}
        if timeout is not None:
            t_sec = float(timeout)
            if t_sec <= 0:
                raise ValueError("Timeout must be a positive number of seconds.")
            fields["TIMEOUT"] = str(t_sec)
        self._current_scope.append(_BlockNode("knex_thread_join", fields=fields))
        return self

    join_thread = wait_for_thread
    join = wait_for_thread

    def stop_all_threads(self) -> KnexBox:
        """Halt all active threads across the entire controller (Opcode 0x04 STOP_ALL_THREADS)."""
        self._current_scope.append(_BlockNode("knex_stop_all_threads"))
        return self

    # -------------------------------------------------------------------------
    # VEX-style Event-Driven Programming & Reactive Interrupt Handlers
    # -------------------------------------------------------------------------

    def when_started(self, fn: Any | None = None) -> _EventHandlerContext:
        """Register the primary entry-point routine (VEXcode: When started)."""
        return _EventHandlerContext(self, "started", fn=fn)

    on_started = when_started

    def when_button_pressed(self, port: int = 1, fn: Any | None = None) -> _EventHandlerContext:
        """Register an interrupt handler triggered when push button is pressed (VEXcode: When button pressed)."""
        return _EventHandlerContext(self, "button_pressed", port=port, fn=fn)

    on_button_pressed = when_button_pressed

    def when_button_released(self, port: int = 1, fn: Any | None = None) -> _EventHandlerContext:
        """Register an interrupt handler triggered when push button is released (VEXcode: When button released)."""
        return _EventHandlerContext(self, "button_released", port=port, fn=fn)

    on_button_released = when_button_released

    def when_distance_less_than(
        self, port: int = 2, threshold_mm: float = 150.0, fn: Any | None = None
    ) -> _EventHandlerContext:
        """Register an interrupt handler triggered when ultrasonic distance drops below threshold (VEXcode: When distance < N)."""
        return _EventHandlerContext(self, "distance_less_than", port=port, threshold=threshold_mm, fn=fn)

    on_distance_below = when_distance_less_than

    def when_distance_greater_than(
        self, port: int = 2, threshold_mm: float = 300.0, fn: Any | None = None
    ) -> _EventHandlerContext:
        """Register an interrupt handler triggered when ultrasonic distance rises above threshold (VEXcode: When distance > N)."""
        return _EventHandlerContext(self, "distance_greater_than", port=port, threshold=threshold_mm, fn=fn)

    on_distance_above = when_distance_greater_than

    def when_sound_greater_than(
        self, threshold: float = 70.0, fn: Any | None = None
    ) -> _EventHandlerContext:
        """Register an interrupt handler triggered when microphone sound level exceeds threshold (mic() > N)."""
        return _EventHandlerContext(self, "sound_greater_than", threshold=threshold, fn=fn)

    on_sound_above = when_sound_greater_than
    when_loud = when_sound_greater_than

    def when_timer_elapsed(self, seconds: float = 5.0, fn: Any | None = None) -> _EventHandlerContext:
        """Register a single-shot timed interrupt handler executing after duration expires (VEXcode: When timer > N)."""
        return _EventHandlerContext(self, "timer", seconds=seconds, fn=fn)

    on_timer = when_timer_elapsed

    def every(self, seconds: float = 1.0, fn: Any | None = None) -> _EventHandlerContext:
        """Register a recurring periodic timer interrupt handler executing repeatedly every N seconds."""
        return _EventHandlerContext(self, "every", seconds=seconds, fn=fn)

    every_seconds = every

    def to_xml(self, hardware_sound_map: dict[int, int] | None = None) -> str:
        """Generate the Blockly XML representation for compilation."""
        inner = _render_chain(self._blocks, hardware_sound_map=hardware_sound_map)
        if not inner:
            start_xml = '<block type="knex_start"/>'
        else:
            start_xml = f'<block type="knex_start"><statement name="DO">{inner}</statement></block>'
        thread_xml = "".join(
            f'<block type="knex_thread_def"><field name="NAME">{xml.sax.saxutils.escape(t.fields.get("NAME", "thread"))}</field>'
            f'<statement name="DO">{_render_chain(t.statements.get("DO", []), hardware_sound_map=hardware_sound_map)}</statement></block>'
            for t in self._threads
        )
        proc_xml = "".join(p.to_xml(hardware_sound_map=hardware_sound_map) for p in self._procedures)
        return f'<xml xmlns="https://developers.google.com/blockly/xml">{start_xml}{thread_xml}{proc_xml}</xml>'

    def compile(
        self,
        compiled_at: datetime | None = None,
        *,
        hardware_sound: bool | None = None,
        audio_quality: str = "high",
    ) -> CompiledProgram:
        """Compile the recorded program into validated controller bytecode."""
        sound_map, auto_sounds = _media.resolve_tone_hardware_map(
            self, hardware_sound=hardware_sound, audio_quality=audio_quality
        )
        xml_data = self.to_xml(hardware_sound_map=sound_map)
        manifest = compile_workspace(
            xml_data, self.name, compiled_at=compiled_at, audio_quality=audio_quality
        )
        program = CompiledProgram.from_manifest(manifest)

        sounds_to_attach = self._sounds or auto_sounds
        if sounds_to_attach:
            program = program.with_sounds(sounds_to_attach)
        if self._images:
            program = program.with_images(self._images)
        return program

    def get_breakpoint_addresses(self) -> list[int]:
        """Return valid instruction entry addresses for hardware breakpoints."""
        return self.compile().get_breakpoint_addresses()

    def upload_dev(
        self,
        name: str | None = None,
        *,
        audio_quality: str = "fast",
        force_sound_reload: bool = False,
    ) -> UploadResult:
        """Compile and upload the program to volatile Development Slot 255 for interactive debugging."""
        if name:
            self.name = name
        compiled = self.compile(audio_quality=audio_quality)
        transport = HidApiTransport.open_first()
        try:
            uploader = ProgramUploader(transport)
            return uploader.upload_dev(compiled, force_sound_reload=force_sound_reload)
        finally:
            transport.close()

    def run(
        self,
        name: str | None = None,
        *,
        single_step: bool = False,
        audio_quality: str = "fast",
        force_sound_reload: bool = False,
    ) -> UploadResult:
        """Compile, stage to Development Slot 255, and remotely start execution on the Control Box.

        Enables 1-click remote execution (including onboard ISD2130 audio playback) directly on
        the physical brick without physical keypad interaction.
        """
        if name:
            self.name = name
        compiled = self.compile(audio_quality=audio_quality)
        transport = HidApiTransport.open_first()
        try:
            uploader = ProgramUploader(transport)
            res = uploader.upload_dev(compiled, force_sound_reload=force_sound_reload)
            if res.success:
                from .debugger import ControllerDebugger

                debugger = ControllerDebugger(transport)
                debugger.start(single_step=single_step)
            return res
        finally:
            transport.close()

    def play_on_hardware(self, name: str | None = None) -> UploadResult:
        """Alias for run(): execute program and play audio directly on the Control Box speaker."""
        return self.run(name=name)

    def run_tethered(
        self,
        transport: Any | None = None,
        poll_interval: float = 0.02,
        max_duration: float | None = None,
        on_telemetry: Callable[[dict[str, Any]], None] | None = None,
    ) -> KnexBox:
        """Execute the program in USB HID tethered hardware RPC mode.

        In tethered mode, the host PC runs the Python control logic (enabling arbitrary
        floating-point math, dynamic data structures, and computer vision integration) while
        streaming 50 Hz control packets (SetMotorValue, SetOutputValue) directly to the
        connected K'NEX Control Box over USB HID.
        """
        from .drive import make_motor_action_report, make_motor_report, make_triled_report
        from .transport import HidApiTransport, MockReportTransport, _make_report

        own_transport = False
        active_transport = transport
        if active_transport is None:
            try:
                active_transport = HidApiTransport.open_first()
                own_transport = True
            except Exception:
                active_transport = MockReportTransport()

        try:
            # 1. Hardware handshake & enable 50 Hz telemetry stream
            active_transport.send_report(_make_report(0x49, 0x41))  # 'IA'
            time.sleep(0.02)
            active_transport.send_report(_make_report(0x41, 0x41))  # 'AA'
            time.sleep(0.02)
            active_transport.send_report(_make_report(0x41, 0x43))  # 'AC'
            time.sleep(0.02)
            active_transport.send_report(_make_report(0x49, 0x42, b"\x01"))  # 'IB 1'

            start_time = time.monotonic()

            def check_deadline() -> bool:
                if max_duration is not None and (time.monotonic() - start_time) >= max_duration:
                    return False
                return True

            # 2. Sequential execution of recorded blocks
            for block in self._blocks:
                if not check_deadline():
                    break

                btype = block.block_type
                if btype == "knex_motor_run":
                    m_port = block.fields.get("MOTOR", "A").upper()
                    m_dir = block.fields.get("DIRECTION", "fwd").lower()
                    spd_val = int(block.fields.get("SPEED", "50"))
                    signed_spd = spd_val if m_dir == "fwd" else -spd_val
                    actions = {m_port: (1, 0.0, signed_spd)}
                    active_transport.send_report(make_motor_action_report(actions))

                elif btype == "knex_motor_rotations":
                    m_port = block.fields.get("MOTOR", "A").upper()
                    m_dir = block.fields.get("DIRECTION", "fwd").lower()
                    spd_val = int(block.fields.get("SPEED", "50"))
                    signed_spd = spd_val if m_dir == "fwd" else -spd_val
                    rot_val = float(block.fields.get("ROTATIONS", "1.0"))
                    actions = {m_port: (3, rot_val, signed_spd)}
                    active_transport.send_report(make_motor_action_report(actions))

                elif btype == "knex_motor_pair":
                    m1 = block.fields.get("MOTOR1", "A").upper()
                    m2 = block.fields.get("MOTOR2", "B").upper()
                    d1 = block.fields.get("DIRECTION1", "fwd").lower()
                    d2 = block.fields.get("DIRECTION2", "fwd").lower()
                    s1 = int(block.fields.get("SPEED1", "50"))
                    s2 = int(block.fields.get("SPEED2", "50"))
                    signed_s1 = s1 if d1 == "fwd" else -s1
                    signed_s2 = s2 if d2 == "fwd" else -s2
                    act_type = block.fields.get("ACTION", "indefinite")
                    if act_type == "rotations":
                        rot_val = float(block.fields.get("ROTATIONS", "1.0"))
                        actions = {m1: (3, rot_val, signed_s1), m2: (3, rot_val, signed_s2)}
                    else:
                        actions = {m1: (1, 0.0, signed_s1), m2: (1, 0.0, signed_s2)}
                    active_transport.send_report(make_motor_action_report(actions))

                elif btype == "knex_stop_motors":
                    target = block.fields.get("MOTOR", "all").lower()
                    if target in ("all", "*"):
                        active_transport.send_report(make_motor_report(0, 0, 0, 0))
                    elif target in ("a", "b", "c", "d"):
                        actions = {target.upper(): (1, 0.0, 0)}
                        active_transport.send_report(make_motor_action_report(actions))

                elif btype == "knex_output_value":
                    ch = int(block.fields.get("OUTPUT", block.fields.get("CHANNEL", "0")))
                    val_str = block.fields.get("VALUE", "0")
                    col_map = {"0": "off", "1": "green", "2": "red", "4": "yellow", "off": "off", "red": "red", "green": "green", "yellow": "yellow"}
                    color_name = col_map.get(val_str.lower(), "off")
                    active_transport.send_report(make_triled_report(ch, color_name))

                elif btype == "knex_wait":
                    wait_sec = float(block.fields.get("SECONDS", "1"))
                    end_wait = time.monotonic() + wait_sec
                    while time.monotonic() < end_wait and check_deadline():
                        raw_pkt = active_transport.receive_report(int(poll_interval * 1000))
                        if raw_pkt and on_telemetry:
                            on_telemetry({"raw": raw_pkt})
                        time.sleep(poll_interval)

            # 3. Clean shutdown: Stop all motors
            active_transport.send_report(make_motor_report(0, 0, 0, 0))

        finally:
            if own_transport and hasattr(active_transport, "close"):
                active_transport.close()

        return self

    def upload(self, slot: int = 0, name: str | None = None) -> UploadResult:
        """Compile and upload the program to a controller slot (0–9) via USB HID."""
        if name:
            self.name = name
        compiled = self.compile()
        transport = HidApiTransport.open_first()
        try:
            uploader = ProgramUploader(transport)
            return uploader.upload_to_slot(slot, compiled)
        finally:
            transport.close()

    def hardware_state(self) -> Any:
        """Get a HardwareState dataclass representing the current setup."""
        from .visual import extract_hardware_state
        return extract_hardware_state(self)

    def hardware_dashboard(self, *, use_color: bool = False) -> str:
        """Render a formatted Unicode box-drawing dashboard for terminal output."""
        from .visual import render_dashboard
        return render_dashboard(self, use_color=use_color)

    def hardware_svg(self, filepath: str | Path | None = None) -> str:
        """Generate a standalone SVG graphic of the hardware state."""
        from .visual import render_svg
        svg = render_svg(self)
        if filepath is not None:
            Path(filepath).write_text(svg, encoding="utf-8")
        return svg

    def show_hardware(self, filepath: str | Path | None = None) -> str:
        """Open an interactive HTML digital twin in the default web browser."""
        from .visual import show_hardware
        return show_hardware(self, filepath=filepath)

    def simulate_timeline(self, *, default_step_time: float = 0.5) -> Any:
        """Simulate execution steps over time and return a Timeline."""
        from .visual import simulate_timeline
        return simulate_timeline(self, default_step_time=default_step_time)

    def timeline_dashboard(self) -> str:
        """Render a formatted ASCII/Unicode execution timeline table."""
        from .visual import simulate_timeline
        return simulate_timeline(self).render_dashboard()

    def show_timeline(self, filepath: str | Path | None = None) -> str:
        """Open an interactive HTML5 playback scrubber in the default web browser."""
        from .visual import simulate_timeline
        return simulate_timeline(self).show(filepath=filepath)

    def replay_telemetry(self, records: list[Any], title: str | None = None) -> Any:
        """Convert recorded controller telemetry events into a visual Timeline."""
        from .visual import replay_telemetry_to_timeline
        return replay_telemetry_to_timeline(records, title=title or f"{self.name} Telemetry Replay")

    def diagnostic_summary(self, records: Any) -> str:
        """Analyze telemetry records and generate a terminal ASCII diagnostic summary."""
        from .visual import analyze_telemetry
        return analyze_telemetry(records, title=f"{self.name} Diagnostic Summary").to_terminal()

    def generate_diagnostic_report(
        self,
        records: Any,
        output_path: str | Path | None = None,
        format: str = "markdown",
    ) -> str:
        """Analyze telemetry records and generate a formatted diagnostic report."""
        from .visual import generate_diagnostic_report
        return generate_diagnostic_report(
            records, output_path=output_path, format=format, title=f"{self.name} Diagnostic Report"
        )

    def disassemble(self) -> str:
        """Compile the program and disassemble into human-readable assembly instructions."""
        return self.compile().disassemble()

    def status(self, transport: Any = None, timeout_sec: float = 1.5) -> Any:
        """Check status of connected Control Box, battery health, and attached hardware."""
        from .probe import probe_controller
        return probe_controller(transport=transport, timeout_sec=timeout_sec)

    probe = status

    def ping(
        self,
        transport: Any = None,
        timeout_sec: float = 1.5,
        flash_led: bool = True,
        play_chime: bool = True,
    ) -> Any:
        """Ping the Control Box, flash visual indicators, play audio chime, and verify ready status."""
        from .probe import ping_controller
        return ping_controller(
            transport=transport,
            timeout_sec=timeout_sec,
            flash_led=flash_led,
            play_chime=play_chime,
        )

    def production_diagnostics(
        self,
        transport: Any = None,
        active_ports: tuple[int, ...] = (2,),
        *,
        inter_byte_delay: float = 0.015,
    ) -> Any:
        """Run non-destructive factory production tests and sensor calibration reads."""
        from .production import ProductionDiagnostics
        from .transport import HidApiTransport

        t = transport or HidApiTransport.open_first()
        should_close = transport is None
        try:
            diag = ProductionDiagnostics(t)
            return diag.run_full_diagnostics(active_ports=active_ports, inter_byte_delay=inter_byte_delay)
        finally:
            if should_close:
                t.close()

    def read_sensor_eeprom(
        self,
        port_or_channel: int = 2,
        count: int = 128,
        transport: Any = None,
    ) -> bytes:
        """Read factory EEPROM bytes from a smart sensor (e.g. ultrasonic on Port 2)."""
        from .production import ProductionDiagnostics
        from .transport import HidApiTransport

        t = transport or HidApiTransport.open_first()
        should_close = transport is None
        try:
            diag = ProductionDiagnostics(t)
            return diag.read_sensor_eeprom(port_or_channel, count=count)
        finally:
            if should_close:
                t.close()

    def monitor_sensors(
        self,
        duration: float = 10.0,
        transport: Any = None,
        *,
        callback: Any = None,
        show_dashboard: bool = True,
        emit_json: bool = False,
    ) -> Any:
        """Monitor real-time sensor telemetry from the connected Control Box."""
        from .monitor import monitor_sensors
        return monitor_sensors(
            transport=transport,
            duration=duration,
            callback=callback,
            show_dashboard=show_dashboard,
            emit_json=emit_json,
        )


    def drive_interactive(
        self,
        default_speed: int = 35,
        *,
        max_duration_sec: float | None = None,
        autobrake: bool = True,
        autobrake_threshold_cm: float = 15.0,
    ) -> None:
        """Launch interactive keyboard teleoperation session (W/A/S/D/Space) over USB HID."""
        from .drive import drive_interactive
        drive_interactive(
            default_speed=default_speed,
            max_duration_sec=max_duration_sec,
            autobrake=autobrake,
            autobrake_threshold_cm=autobrake_threshold_cm,
        )
