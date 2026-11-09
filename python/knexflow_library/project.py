"""Single-file portable project bundle (.knexproj) reader, writer, and compiler.

Bundles student source code (KinexBasic and Blockly XML), hardware media assets
(128x64 LCD frames and RTTTL audio tracks), and 2D virtual arena physics
environment with CRC32 checksum integrity verification.
"""

from __future__ import annotations

import binascii
import json
from dataclasses import asdict, dataclass, field
from pathlib import Path
from typing import Any

from .packages import CompiledProgram, build_sound_area
from .parser import compile_text

PROJECT_FORMAT = "knexflow-project"
PROJECT_VERSION = 1
KNEXFLOW_VERSION = "2.0"


def compute_crc32(payload_str: str) -> str:
    """Compute standard IEEE 802.3 CRC32 checksum as an 8-character lowercase hex string."""
    data = payload_str.encode("utf-8")
    crc = binascii.crc32(data) & 0xFFFFFFFF
    return f"{crc:08x}"


def _normalize_for_json(val: Any) -> Any:
    """Normalize floats that are whole numbers to int so JS and Python produce identical JSON."""
    if isinstance(val, float) and val.is_integer():
        return int(val)
    if isinstance(val, dict):
        return {k: _normalize_for_json(v) for k, v in val.items()}
    if isinstance(val, list):
        return [_normalize_for_json(v) for v in val]
    return val


def _compute_payload_json(
    metadata: dict[str, Any],
    program: dict[str, Any],
    assets: dict[str, Any],
    arena: dict[str, Any],
) -> str:
    raw = {
        "metadata": metadata,
        "program": program,
        "assets": assets,
        "arena": arena,
    }
    normalized = _normalize_for_json(raw)
    return json.dumps(normalized, separators=(",", ":"))


@dataclass
class ProjectMetadata:
    name: str = "Untitled Project"
    author: str = ""
    description: str = ""
    targetSlot: int = 0
    targetDevice: str = "KNEX-ControlBox-PIC16F1527"


@dataclass
class ProjectProgram:
    editorMode: str = "text"
    kinexbasic: str = ""
    blocklyXml: str = ""


@dataclass
class ProjectAssets:
    lcdFrames: list[dict[str, Any]] = field(default_factory=list)
    audioTracks: list[dict[str, Any]] = field(default_factory=list)


@dataclass
class ProjectArena:
    preset: str = "slalom"
    drivetrain: dict[str, Any] = field(
        default_factory=lambda: {
            "wheelDiameterMm": 54,
            "trackWidthMm": 135,
            "driveMode": "differential",
        }
    )
    robotPose: dict[str, Any] = field(
        default_factory=lambda: {"x": 200, "y": 150, "heading": 0.0}
    )
    obstacles: list[dict[str, Any]] = field(default_factory=list)


@dataclass
class KnexProject:
    """A portable K'NEX Flow Studio project bundle (.knexproj)."""

    metadata: ProjectMetadata = field(default_factory=ProjectMetadata)
    program: ProjectProgram = field(default_factory=ProjectProgram)
    assets: ProjectAssets = field(default_factory=ProjectAssets)
    arena: ProjectArena = field(default_factory=ProjectArena)
    exportedAt: str = ""
    checksum: str = ""
    format: str = PROJECT_FORMAT
    version: int = PROJECT_VERSION
    knexflowVersion: str = KNEXFLOW_VERSION

    def __post_init__(self) -> None:
        if not self.checksum:
            self.update_checksum()

    def update_checksum(self) -> str:
        payload_str = _compute_payload_json(
            asdict(self.metadata),
            asdict(self.program),
            asdict(self.assets),
            asdict(self.arena),
        )
        self.checksum = compute_crc32(payload_str)
        return self.checksum

    def to_dict(self) -> dict[str, Any]:
        self.update_checksum()
        return {
            "format": self.format,
            "version": self.version,
            "knexflowVersion": self.knexflowVersion,
            "exportedAt": self.exportedAt,
            "metadata": asdict(self.metadata),
            "program": asdict(self.program),
            "assets": asdict(self.assets),
            "arena": asdict(self.arena),
            "checksum": self.checksum,
        }

    def to_json(self, pretty: bool = True) -> str:
        return json.dumps(self.to_dict(), indent=2 if pretty else None)

    def export_bundle(self, output_path: str | Path) -> Path:
        """Write project bundle to a .knexproj file."""
        out = Path(output_path)
        out.parent.mkdir(parents=True, exist_ok=True)
        out.write_text(self.to_json(pretty=True), encoding="utf-8")
        return out

    @classmethod
    def from_dict(cls, data: dict[str, Any], verify_checksum: bool = True) -> KnexProject:
        """Load and validate a project bundle from a dictionary."""
        if not isinstance(data, dict):
            raise ValueError("Project bundle data must be a dictionary.")

        if data.get("format") != PROJECT_FORMAT:
            raise ValueError(
                f"Unsupported project format: expected '{PROJECT_FORMAT}', got '{data.get('format')}'."
            )

        if data.get("version") != PROJECT_VERSION:
            raise ValueError(
                f"Unsupported bundle version: expected {PROJECT_VERSION}, got {data.get('version')}."
            )

        meta_dict = data.get("metadata", {})
        metadata = ProjectMetadata(
            name=str(meta_dict.get("name", "Untitled Project")),
            author=str(meta_dict.get("author", "")),
            description=str(meta_dict.get("description", "")),
            targetSlot=int(meta_dict.get("targetSlot", 0)),
            targetDevice=str(meta_dict.get("targetDevice", "KNEX-ControlBox-PIC16F1527")),
        )

        prog_dict = data.get("program", {})
        program = ProjectProgram(
            editorMode=str(prog_dict.get("editorMode", "text")),
            kinexbasic=str(prog_dict.get("kinexbasic", "")),
            blocklyXml=str(prog_dict.get("blocklyXml", "")),
        )

        assets_dict = data.get("assets", {})
        assets = ProjectAssets(
            lcdFrames=list(assets_dict.get("lcdFrames", [])),
            audioTracks=list(assets_dict.get("audioTracks", [])),
        )

        arena_dict = data.get("arena", {})
        arena = ProjectArena(
            preset=str(arena_dict.get("preset", "slalom")),
            drivetrain=dict(
                arena_dict.get(
                    "drivetrain",
                    {"wheelDiameterMm": 54, "trackWidthMm": 135, "driveMode": "differential"},
                )
            ),
            robotPose=dict(arena_dict.get("robotPose", {"x": 200, "y": 150, "heading": 0.0})),
            obstacles=list(arena_dict.get("obstacles", [])),
        )

        checksum = str(data.get("checksum", ""))
        if verify_checksum and checksum:
            payload_str = _compute_payload_json(
                asdict(metadata),
                asdict(program),
                asdict(assets),
                asdict(arena),
            )
            expected_crc = compute_crc32(payload_str)
            if checksum != expected_crc:
                raise ValueError(
                    f"Project bundle integrity error: Checksum mismatch "
                    f"(expected {expected_crc}, got {checksum}). The file may be corrupted."
                )

        return cls(
            metadata=metadata,
            program=program,
            assets=assets,
            arena=arena,
            exportedAt=str(data.get("exportedAt", "")),
            checksum=checksum,
            format=str(data.get("format", PROJECT_FORMAT)),
            version=int(data.get("version", PROJECT_VERSION)),
            knexflowVersion=str(data.get("knexflowVersion", KNEXFLOW_VERSION)),
        )

    @classmethod
    def from_bundle(
        cls, bundle_path: str | Path, verify_checksum: bool = True
    ) -> KnexProject:
        """Read and validate a .knexproj file from disk."""
        path = Path(bundle_path)
        if not path.is_file():
            raise FileNotFoundError(f"Project bundle not found: {path}")

        try:
            content = json.loads(path.read_text(encoding="utf-8"))
        except json.JSONDecodeError as err:
            raise ValueError(f"Invalid .knexproj JSON file: {err}") from err

        return cls.from_dict(content, verify_checksum=verify_checksum)

    def compile(self, target_slot: int | None = None) -> CompiledProgram:
        """Compile the project bundle's KinexBasic program into a standalone PIC16F1527 package."""
        from .parser import parse_text
        box = parse_text(self.program.kinexbasic, name=self.metadata.name)
        compiled = box.compile()
        return compiled
