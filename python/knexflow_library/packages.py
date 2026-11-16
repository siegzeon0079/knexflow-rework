"""Portable validation and serialization for compiled controller packages."""

from __future__ import annotations

import base64
import binascii
import hashlib
import json
import zipfile
from pathlib import Path
from dataclasses import dataclass, field
from typing import Any

CONTROL_PROGRAM_CAPACITY = 32768
IMAGE_AREA_CAPACITY = 32768
SOUND_AREA_CAPACITY = 131072


def _integer(value: Any, name: str, minimum: int, maximum: int) -> int:
    if type(value) is not int or not minimum <= value <= maximum:
        raise ValueError(f"{name} must be an integer from {minimum} to {maximum}.")
    return value


def _decode_area(value: Any, name: str, capacity: int) -> bytes:
    if not isinstance(value, str):
        raise ValueError(f"{name} must be base64 text.")
    try:
        data = base64.b64decode(value, validate=True)
    except (binascii.Error, ValueError) as error:
        raise ValueError(f"{name} contains invalid base64 data.") from error
    if len(data) != capacity:
        raise ValueError(f"{name} must decode to exactly {capacity} bytes.")
    return data


@dataclass(frozen=True)
class SoundDirectoryEntry:
    """An individual compressed sound asset entry within a K'NEX sound area."""

    index: int
    start_offset: int
    end_offset: int
    length: int
    payload: bytes


def parse_sound_area(
    area: bytes, usable_length: int, checksum: int
) -> tuple[SoundDirectoryEntry, ...]:
    """Parse and validate the sound directory and payloads in a 131,072-byte sound area."""
    if not isinstance(area, (bytes, bytearray)):
        raise ValueError("soundArea must be bytes.")
    if len(area) != SOUND_AREA_CAPACITY:
        raise ValueError("soundArea must be exactly 131072 bytes.")
    _integer(usable_length, "soundLength", 1, len(area))
    _integer(checksum, "soundChecksum", 0, 0xFFFFFF)

    if area[:5] != bytes((0xCF, 0xFF, 0xFF, 0, 0)) or area[5:23] != b"\xff" * 18:
        raise ValueError("soundArea has an invalid compiler header.")
    first_start = int.from_bytes(area[23:26], "little")
    if first_start < 40 or (first_start - 34) % 6:
        raise ValueError("soundArea has an invalid sound directory.")
    sound_count = (first_start - 34) // 6
    trailer_offset = 23 + sound_count * 6
    if sound_count < 1 or trailer_offset + 11 > len(area):
        raise ValueError("soundArea has an invalid sound count.")
    if area[trailer_offset : trailer_offset + 6] != b"\xff" * 6:
        raise ValueError("soundArea has an invalid directory trailer.")
    if int.from_bytes(area[trailer_offset + 6 : trailer_offset + 8], "big") != sound_count:
        raise ValueError("soundArea directory count does not match its header.")

    entries: list[SoundDirectoryEntry] = []
    expected_start = first_start
    for index in range(sound_count):
        entry_offset = 23 + index * 6
        start = int.from_bytes(area[entry_offset : entry_offset + 3], "little")
        end = int.from_bytes(area[entry_offset + 3 : entry_offset + 6], "little")
        if start != expected_start or end < start or end >= len(area):
            raise ValueError(f"soundArea has an invalid directory entry {index}.")
        payload = bytes(area[start : end + 1])
        entries.append(
            SoundDirectoryEntry(
                index=index,
                start_offset=start,
                end_offset=end,
                length=len(payload),
                payload=payload,
            )
        )
        expected_start = end + 1
    if usable_length < expected_start:
        raise ValueError("soundLength does not include all sound payloads.")

    checksum_offset = trailer_offset + 8
    actual_checksum = (
        sum(area[:checksum_offset] + b"\x00\x00\x00" + area[checksum_offset + 3 :])
        & 0xFFFFFF
    )
    trailer_checksum = int.from_bytes(area[checksum_offset : checksum_offset + 3], "big")
    if checksum != actual_checksum or trailer_checksum != actual_checksum:
        raise ValueError("soundArea checksum does not match its contents.")
    return tuple(entries)


def build_sound_area(
    compressed_sounds: list[bytes | bytearray] | tuple[bytes | bytearray, ...]
) -> tuple[bytes, int, int]:
    """Build a standard 131,072-byte sound area from a sequence of compressed sound payloads.

    Returns (sound_area_bytes, usable_length, checksum).
    Matches KnexProtocolEngine.buildSoundArea byte-for-byte.
    """
    if not isinstance(compressed_sounds, (list, tuple)) or len(compressed_sounds) == 0:
        raise ValueError("At least one compressed sound asset is required.")
    if len(compressed_sounds) > 0xFFFF:
        raise ValueError("Sound area supports at most 65535 sound assets.")

    sounds: list[bytes] = []
    for index, sound in enumerate(compressed_sounds):
        if not isinstance(sound, (bytes, bytearray)) or len(sound) == 0:
            raise ValueError(f"Compressed sound {index} must be a non-empty bytes object.")
        sounds.append(bytes(sound))

    payload_start = 34 + (len(sounds) * 6)
    payload_length = sum(len(sound) for sound in sounds)
    usable_length = payload_start + payload_length
    if usable_length > SOUND_AREA_CAPACITY:
        raise ValueError(
            f"Sound area of {usable_length} bytes exceeds the K'NEX {SOUND_AREA_CAPACITY}-byte capacity."
        )

    area = bytearray(SOUND_AREA_CAPACITY)
    area[:5] = bytes((0xCF, 0xFF, 0xFF, 0x00, 0x00))
    area[5:23] = b"\xff" * 18

    payload_offset = payload_start
    for index, sound in enumerate(sounds):
        entry_offset = 23 + index * 6
        end_offset = payload_offset + len(sound) - 1
        area[entry_offset : entry_offset + 3] = payload_offset.to_bytes(3, "little")
        area[entry_offset + 3 : entry_offset + 6] = end_offset.to_bytes(3, "little")
        area[payload_offset : payload_offset + len(sound)] = sound
        payload_offset += len(sound)

    trailer_offset = 23 + len(sounds) * 6
    area[trailer_offset : trailer_offset + 6] = b"\xff" * 6
    area[trailer_offset + 6 : trailer_offset + 8] = len(sounds).to_bytes(2, "big")

    checksum_offset = trailer_offset + 8
    checksum = (
        sum(area[:checksum_offset] + b"\x00\x00\x00" + area[checksum_offset + 3 :])
        & 0xFFFFFF
    )
    area[checksum_offset : checksum_offset + 3] = checksum.to_bytes(3, "big")

    return bytes(area), usable_length, checksum


def export_sound_bundle(
    source: CompiledProgram | list[bytes | bytearray] | tuple[bytes | bytearray, ...],
    output_path: str | Path,
    metadata: dict[str, Any] | None = None,
) -> Path:
    """Export compressed sound assets as a portable .knexsound zip archive."""
    out = Path(output_path)
    out.parent.mkdir(parents=True, exist_ok=True)

    if isinstance(source, CompiledProgram):
        sound_payloads = source.extract_sounds()
        base_meta = dict(source.metadata.get("soundMetadata", {}))
    elif isinstance(source, (list, tuple)):
        sound_payloads = [bytes(s) for s in source]
        base_meta = {}
    else:
        raise ValueError("source must be a CompiledProgram or a sequence of sound bytes.")

    if not sound_payloads:
        raise ValueError("Cannot export empty sound bundle; at least one sound asset is required.")

    if metadata:
        base_meta.update(metadata)

    area, usable_length, checksum = build_sound_area(sound_payloads)
    manifest_data = {
        "format": "knexflow-sound-bundle",
        "version": 1,
        "soundCount": len(sound_payloads),
        "soundLength": usable_length,
        "soundChecksum": checksum,
        "metadata": base_meta,
        "assets": [
            {
                "index": i,
                "filename": f"sound_{i:03d}.bin",
                "length": len(payload),
                "sha256": hashlib.sha256(payload).hexdigest(),
            }
            for i, payload in enumerate(sound_payloads)
        ],
    }

    with zipfile.ZipFile(out, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        zf.writestr("sound_manifest.json", json.dumps(manifest_data, indent=2))
        for i, payload in enumerate(sound_payloads):
            zf.writestr(f"sound_{i:03d}.bin", payload)

    return out


def import_sound_bundle(
    bundle_path: str | Path,
) -> tuple[list[bytes], dict[str, Any]]:
    """Import and validate sound payloads from a .knexsound or .zip bundle."""
    path = Path(bundle_path)
    if not path.is_file():
        raise FileNotFoundError(f"Sound bundle not found: {path}")

    with zipfile.ZipFile(path, "r") as zf:
        namelist = set(zf.namelist())
        if "sound_manifest.json" not in namelist:
            raise ValueError("Sound bundle is missing sound_manifest.json.")

        manifest = json.loads(zf.read("sound_manifest.json").decode("utf-8"))
        if manifest.get("format") != "knexflow-sound-bundle":
            raise ValueError(f"Unsupported bundle format: {manifest.get('format')}")

        assets = manifest.get("assets", [])
        if not assets or not isinstance(assets, list):
            raise ValueError("Sound bundle manifest contains no sound assets.")

        sounds: list[bytes] = []
        for item in assets:
            fname = item["filename"]
            if fname not in namelist:
                raise ValueError(f"Sound file '{fname}' declared in manifest not found in bundle archive.")
            payload = zf.read(fname)
            expected_hash = item.get("sha256")
            if expected_hash and hashlib.sha256(payload).hexdigest() != expected_hash:
                raise ValueError(f"Checksum mismatch for sound asset '{fname}'.")
            sounds.append(payload)

    build_sound_area(sounds)
    return sounds, manifest


def _sound_metadata(area: bytes, usable_length: int, checksum: int) -> int:
    return len(parse_sound_area(area, usable_length, checksum))


@dataclass(frozen=True)
class CompiledProgram:
    """A validated K'NEX controller package; it does not execute programs."""

    name: str
    control_program: bytes
    control_program_length: int
    image_area: bytes = bytes(IMAGE_AREA_CAPACITY)
    image_length: int = 0
    sound_area: bytes = b""
    sound_length: int = 0
    sound_checksum: int = 0
    compiler: str = "unknown"
    metadata: dict[str, Any] = field(default_factory=dict)
    sound_descriptors: tuple[dict[str, Any], ...] = ()
    sound_sample_rate: int = 8000

    def __post_init__(self) -> None:
        if not isinstance(self.name, str):
            raise ValueError("name must be a string.")
        if not isinstance(self.compiler, str):
            raise ValueError("compiler must be a string.")
        if not isinstance(self.control_program, bytes) or len(self.control_program) != CONTROL_PROGRAM_CAPACITY:
            raise ValueError("controlProgram must be exactly 32768 bytes.")
        if not isinstance(self.image_area, bytes) or len(self.image_area) != IMAGE_AREA_CAPACITY:
            raise ValueError("imageArea must be exactly 32768 bytes.")
        _integer(self.control_program_length, "controlProgramLength", 1, len(self.control_program))
        _integer(self.image_length, "imageLength", 0, len(self.image_area))
        if self.sound_length == 0:
            if self.sound_area:
                raise ValueError("soundArea cannot be present when soundLength is zero.")
            if self.sound_checksum != 0:
                raise ValueError("soundChecksum must be zero when soundLength is zero.")
        else:
            if not isinstance(self.sound_area, bytes):
                raise ValueError("soundArea must be bytes.")
            _sound_metadata(self.sound_area, self.sound_length, self.sound_checksum)
        if not isinstance(self.metadata, dict):
            raise ValueError("metadata must be a JSON object.")

    @classmethod
    def from_file(cls, path: str | Path) -> CompiledProgram:
        """Load a compiled program package from a JSON or .knexpackage file."""
        content = Path(path).read_text(encoding="utf-8")
        return cls.from_manifest(json.loads(content))

    @classmethod
    def from_manifest(cls, manifest: Any) -> CompiledProgram:
        if not isinstance(manifest, dict):
            raise ValueError("Compiler package must be a JSON object.")
        control = _decode_area(
            manifest.get("controlProgram"), "controlProgram", CONTROL_PROGRAM_CAPACITY
        )
        image_value = manifest.get("imageArea")
        image = (
            bytes(IMAGE_AREA_CAPACITY)
            if image_value is None
            else _decode_area(image_value, "imageArea", IMAGE_AREA_CAPACITY)
        )
        image_length = manifest.get("imageLength", 0)
        if type(image_length) is not int:
            raise ValueError("imageLength must be an integer.")

        sound_value = manifest.get("soundArea")
        sound_length = manifest.get("soundLength", 0)
        sound_checksum = manifest.get("soundChecksum", 0)
        if sound_value is None:
            if sound_length != 0 or sound_checksum != 0:
                raise ValueError("Sound metadata requires a soundArea.")
            sound = b""
        else:
            sound = _decode_area(sound_value, "soundArea", SOUND_AREA_CAPACITY)
            if type(sound_length) is not int or type(sound_checksum) is not int:
                raise ValueError("soundLength and soundChecksum must be integers.")

        raw_descriptors = manifest.get("soundDescriptors")
        sound_descriptors: tuple[dict[str, Any], ...] = (
            tuple(dict(d) for d in raw_descriptors if isinstance(d, dict))
            if isinstance(raw_descriptors, (list, tuple))
            else ()
        )
        raw_sample_rate = manifest.get("soundSampleRate", 8000)
        sound_sample_rate = int(raw_sample_rate) if raw_sample_rate is not None else 8000

        reserved = {
            "name", "compiler", "controlProgram", "controlProgramLength",
            "imageArea", "imageLength", "soundArea", "soundLength", "soundChecksum",
            "soundDescriptors", "soundSampleRate",
        }
        return cls(
            name=manifest.get("name", "Compiled K'NEX program"),
            control_program=control,
            control_program_length=manifest.get("controlProgramLength"),
            image_area=image,
            image_length=image_length,
            sound_area=sound,
            sound_length=sound_length,
            sound_checksum=sound_checksum,
            compiler=manifest.get("compiler", "unknown"),
            metadata={key: value for key, value in manifest.items() if key not in reserved},
            sound_descriptors=sound_descriptors,
            sound_sample_rate=sound_sample_rate,
        )

    def to_manifest(self) -> dict[str, Any]:
        manifest = {
            **self.metadata,
            "name": self.name,
            "compiler": self.compiler,
            "controlProgram": base64.b64encode(self.control_program).decode("ascii"),
            "controlProgramLength": self.control_program_length,
            "imageArea": base64.b64encode(self.image_area).decode("ascii"),
            "imageLength": self.image_length,
        }
        if self.sound_length:
            manifest.update(
                soundArea=base64.b64encode(self.sound_area).decode("ascii"),
                soundLength=self.sound_length,
                soundChecksum=self.sound_checksum,
            )
        if self.sound_descriptors:
            manifest["soundDescriptors"] = [dict(d) for d in self.sound_descriptors]
            manifest["soundSampleRate"] = self.sound_sample_rate
        return manifest

    @property
    def sounds(self) -> tuple[SoundDirectoryEntry, ...]:
        """Parsed sound assets contained in this compiled package."""
        if not self.sound_area or self.sound_length == 0:
            return ()
        return parse_sound_area(self.sound_area, self.sound_length, self.sound_checksum)

    def with_sounds(
        self,
        compressed_sounds: list[bytes | bytearray] | tuple[bytes | bytearray, ...],
        *,
        sound_descriptors: tuple[dict[str, Any], ...] | list[dict[str, Any]] | None = None,
        sound_sample_rate: int | None = None,
    ) -> CompiledProgram:
        """Return a copy of this program package with new compressed sound assets attached."""
        sound_area, sound_length, sound_checksum = build_sound_area(compressed_sounds)
        raw_desc = (
            sound_descriptors
            if sound_descriptors is not None
            else getattr(compressed_sounds, "descriptors", None)
        )
        resolved_desc: tuple[dict[str, Any], ...] = (
            tuple(dict(d) for d in raw_desc if isinstance(d, dict))
            if isinstance(raw_desc, (list, tuple))
            else ()
        )
        resolved_rate = (
            int(sound_sample_rate)
            if sound_sample_rate is not None
            else int(getattr(compressed_sounds, "sample_rate", self.sound_sample_rate))
        )
        return CompiledProgram(
            name=self.name,
            control_program=self.control_program,
            control_program_length=self.control_program_length,
            image_area=self.image_area,
            image_length=self.image_length,
            sound_area=sound_area,
            sound_length=sound_length,
            sound_checksum=sound_checksum,
            compiler=self.compiler,
            metadata=dict(self.metadata),
            sound_descriptors=resolved_desc,
            sound_sample_rate=resolved_rate,
        )

    def with_images(
        self, frames: list[bytes | bytearray] | tuple[bytes | bytearray, ...]
    ) -> CompiledProgram:
        """Return a copy of this program package with bitmap image frames attached."""
        from .image import build_image_area
        image_area, image_length = build_image_area(frames)
        return CompiledProgram(
            name=self.name,
            control_program=self.control_program,
            control_program_length=self.control_program_length,
            image_area=image_area,
            image_length=image_length,
            sound_area=self.sound_area,
            sound_length=self.sound_length,
            sound_checksum=self.sound_checksum,
            compiler=self.compiler,
            metadata=dict(self.metadata),
            sound_descriptors=self.sound_descriptors,
            sound_sample_rate=self.sound_sample_rate,
        )

    def extract_images(self) -> list[bytes]:
        """Extract individual 1,024-byte image frames from imageArea."""
        frames: list[bytes] = []
        frame_count = self.image_length // 1024
        for idx in range(frame_count):
            offset = idx * 1024
            frames.append(self.image_area[offset : offset + 1024])
        return frames

    def extract_sounds(self) -> list[bytes]:
        """Extract individual sound payload byte sequences."""
        return [entry.payload for entry in self.sounds]

    def export_sound_bundle(
        self, output_path: str | Path, metadata: dict[str, Any] | None = None
    ) -> Path:
        """Export sound assets contained in this program package to a .knexsound bundle."""
        return export_sound_bundle(self, output_path, metadata=metadata)

    def with_sound_bundle(self, bundle_path: str | Path) -> CompiledProgram:
        """Return a copy of this program with sound assets imported from a bundle archive."""
        sounds, meta = import_sound_bundle(bundle_path)
        updated_metadata = dict(self.metadata)
        if meta.get("metadata"):
            updated_metadata["soundMetadata"] = meta["metadata"]
        prog = self.with_sounds(sounds)
        return CompiledProgram(
            name=prog.name,
            control_program=prog.control_program,
            control_program_length=prog.control_program_length,
            image_area=prog.image_area,
            image_length=prog.image_length,
            sound_area=prog.sound_area,
            sound_length=prog.sound_length,
            sound_checksum=prog.sound_checksum,
            compiler=prog.compiler,
            metadata=updated_metadata,
        )

    @property
    def bytecode(self) -> bytes:
        """Alias for control_program bytes."""
        return self.control_program

    def disassemble(self) -> str:
        """Disassemble the control program bytecode into human-readable assembly instructions."""
        from .disassembler import disassemble_program
        return disassemble_program(self)

    def disassemble_instructions(self) -> list[Any]:
        """Disassemble the control program bytecode into structured instruction records."""
        from .disassembler import disassemble_bytecode
        return disassemble_bytecode(
            self.control_program, usable_length=self.control_program_length
        )

    def get_breakpoint_addresses(self) -> list[int]:
        """Return all valid instruction entry addresses suitable for hardware breakpoint traps."""
        return [instr.offset for instr in self.disassemble_instructions()]

    def get_address_for_id(self, compile_id: int) -> int | None:
        """Find the 16-bit bytecode address for a given compile/item ID."""
        for instr in self.disassemble_instructions():
            if instr.compile_id == compile_id:
                return instr.offset
        return None

    def get_id_for_address(self, address: int) -> int | None:
        """Find the compile/item ID for a given bytecode address."""
        for instr in self.disassemble_instructions():
            if instr.offset == address:
                return instr.compile_id
        return None

    def profile_resources(self) -> dict[str, Any]:
        """Compute static hardware resource utilization for this compiled package."""
        from .compiler import profile_program_resources
        return profile_program_resources(self)
