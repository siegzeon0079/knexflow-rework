"""K'NEX Studio CAD model schema, parser, and kinematics extraction.

Enables reading and synthesizing 3D digital model files (.json) compatible with
Ed-GPT/knex-studio, computing Bills of Materials (BOM), and deriving physical
chassis geometry (wheel diameter, track width gauge, motor/sensor port assignments)
directly into K'NEX Flow kinematics and ROS 2 configurations.
"""

from __future__ import annotations

import json
import math
from dataclasses import asdict, dataclass, field
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

from .parts import ALL_PARTS, lookup_part


@dataclass
class KnexPartInstance:
    """An individual K'NEX component placed within a 3D model."""
    id: str
    part_type: str
    color: str = ""
    x: float = 0.0
    y: float = 0.0
    z: float = 0.0
    rx: float = 0.0
    ry: float = 0.0
    rz: float = 0.0
    port: Optional[str] = None       # e.g. "A", "B", "1", "2"
    role: str = ""                   # e.g. "left_wheel", "right_wheel", "chassis"
    connections: List[str] = field(default_factory=list)

    def to_dict(self) -> Dict[str, Any]:
        d: Dict[str, Any] = {
            "id": self.id,
            "type": self.part_type,
            "color": self.color,
            "position": [round(self.x, 2), round(self.y, 2), round(self.z, 2)],
            "rotation": [round(self.rx, 2), round(self.ry, 2), round(self.rz, 2)],
        }
        if self.port is not None:
            d["port"] = self.port
        if self.role:
            d["role"] = self.role
        if self.connections:
            d["connections"] = self.connections
        return d

    @classmethod
    def from_dict(cls, d: Dict[str, Any]) -> KnexPartInstance:
        pos = d.get("position", [0.0, 0.0, 0.0])
        rot = d.get("rotation", [0.0, 0.0, 0.0])
        return cls(
            id=str(d.get("id", "")),
            part_type=str(d.get("type", d.get("part_type", "rod_blue"))),
            color=str(d.get("color", "")),
            x=float(pos[0] if len(pos) > 0 else 0.0),
            y=float(pos[1] if len(pos) > 1 else 0.0),
            z=float(pos[2] if len(pos) > 2 else 0.0),
            rx=float(rot[0] if len(rot) > 0 else 0.0),
            ry=float(rot[1] if len(rot) > 1 else 0.0),
            rz=float(rot[2] if len(rot) > 2 else 0.0),
            port=str(d["port"]) if "port" in d else None,
            role=str(d.get("role", "")),
            connections=list(d.get("connections", [])),
        )


@dataclass
class DrivetrainGeometry:
    """Extracted physical chassis parameters for kinematics and ROS dead-reckoning."""
    wheel_diameter_mm: float = 54.0
    track_width_mm: float = 135.0
    wheel_count: int = 2
    left_motor_port: str = "A"
    right_motor_port: str = "B"
    distance_sensor_port: Optional[int] = 2
    button_sensor_port: Optional[int] = 1
    light_sensor_port: Optional[int] = None
    total_weight_grams: float = 0.0

    @property
    def wheel_diameter_m(self) -> float:
        return self.wheel_diameter_mm * 0.001

    @property
    def track_width_m(self) -> float:
        return self.track_width_mm * 0.001

    def to_ros_config(self) -> Dict[str, Any]:
        """Convert extracted geometry into KnexRosBridge configuration parameters."""
        return {
            "wheel_diameter_m": round(self.wheel_diameter_m, 4),
            "track_width_m": round(self.track_width_m, 4),
            "left_motor_port": self.left_motor_port,
            "right_motor_port": self.right_motor_port,
            "distance_port": self.distance_sensor_port or 2,
            "button_port": self.button_sensor_port or 1,
        }


class KnexStudioModel:
    """A complete K'NEX 3D digital model structure."""

    def __init__(
        self,
        name: str = "Untitled Model",
        version: str = "1.0",
        metadata: Optional[Dict[str, Any]] = None,
    ) -> None:
        self.name = name
        self.version = version
        self.metadata = metadata or {}
        self.parts: List[KnexPartInstance] = []

    def add_part(self, part: KnexPartInstance) -> KnexPartInstance:
        """Add a part instance to the model."""
        self.parts.append(part)
        return part

    def bill_of_materials(self) -> Dict[str, int]:
        """Generate a complete Bill of Materials (BOM) counting each part type."""
        bom: Dict[str, int] = {}
        for p in self.parts:
            def_obj = lookup_part(p.part_type)
            name = def_obj.name if def_obj else p.part_type
            bom[name] = bom.get(name, 0) + 1
        return dict(sorted(bom.items(), key=lambda x: (-x[1], x[0])))

    def calculate_total_weight(self) -> float:
        """Estimate the total physical weight of the assembled model in grams."""
        total = 0.0
        for p in self.parts:
            def_obj = lookup_part(p.part_type)
            if def_obj:
                total += def_obj.weight_grams
        return round(total, 1)

    def extract_drivetrain_geometry(self) -> DrivetrainGeometry:
        """Analyze parts and 3D positions to derive calibrated kinematics."""
        wheels: List[KnexPartInstance] = []
        motors: List[KnexPartInstance] = []
        sensors: List[KnexPartInstance] = []

        for p in self.parts:
            def_obj = lookup_part(p.part_type)
            if not def_obj:
                continue
            if def_obj.category == "wheel":
                wheels.append(p)
            elif def_obj.category == "motor":
                motors.append(p)
            elif def_obj.category == "sensor":
                sensors.append(p)

        # 1. Determine wheel diameter
        wheel_dia = 54.0
        if wheels:
            def_w = lookup_part(wheels[0].part_type)
            if def_w and def_w.diameter_mm > 0:
                wheel_dia = def_w.diameter_mm

        # 2. Determine track width gauge from lateral distance between wheels
        track_width = 135.0
        if len(wheels) >= 2:
            # Sort wheels along X axis to find left and right extremities
            wheels_sorted = sorted(wheels, key=lambda w: w.x)
            left_w = wheels_sorted[0]
            right_w = wheels_sorted[-1]
            dist_x = abs(right_w.x - left_w.x)
            if dist_x >= 20.0:
                track_width = round(dist_x, 1)

        # 3. Determine motor ports
        port_a = "A"
        port_b = "B"
        for m in motors:
            if m.role in ("left_motor", "left") and m.port:
                port_a = m.port.upper()
            elif m.role in ("right_motor", "right") and m.port:
                port_b = m.port.upper()

        # 4. Determine sensor ports
        dist_port = 2
        btn_port = 1
        light_port = None
        for s in sensors:
            if "ultrasonic" in s.part_type or s.role == "distance":
                if s.port and s.port.isdigit():
                    dist_port = int(s.port)
            elif "button" in s.part_type or s.role == "bumper":
                if s.port and s.port.isdigit():
                    btn_port = int(s.port)
            elif "light" in s.part_type or s.role == "line_follower":
                if s.port and s.port.isdigit():
                    light_port = int(s.port)

        return DrivetrainGeometry(
            wheel_diameter_mm=wheel_dia,
            track_width_mm=track_width,
            wheel_count=max(2, len(wheels)),
            left_motor_port=port_a,
            right_motor_port=port_b,
            distance_sensor_port=dist_port,
            button_sensor_port=btn_port,
            light_sensor_port=light_port,
            total_weight_grams=self.calculate_total_weight(),
        )

    def to_dict(self) -> Dict[str, Any]:
        """Serialize model into K'NEX Studio compatible dictionary."""
        return {
            "generator": "K'NEX Flow CAD Subsystem",
            "name": self.name,
            "version": self.version,
            "metadata": self.metadata,
            "part_count": len(self.parts),
            "parts": [p.to_dict() for p in self.parts],
        }

    def to_json(self, indent: int = 2) -> str:
        """Serialize model into formatted JSON string."""
        return json.dumps(self.to_dict(), indent=indent)

    def save(self, path: str | Path) -> Path:
        """Save model JSON file to disk."""
        p = Path(path)
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_text(self.to_json(), encoding="utf-8")
        return p

    @classmethod
    def from_dict(cls, data: Dict[str, Any]) -> KnexStudioModel:
        """Construct model from a parsed dictionary."""
        name = str(data.get("name", data.get("title", "Untitled Model")))
        version = str(data.get("version", "1.0"))
        metadata = dict(data.get("metadata", {}))
        model = cls(name=name, version=version, metadata=metadata)
        for part_d in data.get("parts", []):
            model.add_part(KnexPartInstance.from_dict(part_d))
        return model

    @classmethod
    def from_json(cls, json_str: str) -> KnexStudioModel:
        """Construct model from a JSON string."""
        return cls.from_dict(json.loads(json_str))

    @classmethod
    def from_file(cls, path: str | Path) -> KnexStudioModel:
        """Load and parse a K'NEX Studio model JSON file."""
        p = Path(path)
        return cls.from_json(p.read_text(encoding="utf-8"))
