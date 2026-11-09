"""K'NEX Studio CAD integration package for K'NEX Flow.

Enables importing, parsing, and exporting 3D digital model files (.json)
compatible with Ed-GPT/knex-studio, estimating Bills of Materials (BOM),
and extracting physical chassis dimensions into kinematics and ROS 2 bridges.
"""

from __future__ import annotations

from .model import DrivetrainGeometry, KnexPartInstance, KnexStudioModel
from .parts import (
    ALL_PARTS,
    CONNECTOR_DEFS,
    ELECTRONIC_DEFS,
    GEAR_DEFS,
    ROD_DEFS,
    WHEEL_DEFS,
    KnexPartDef,
    lookup_part,
)
from .templates import (
    create_sentry_turret_model,
    create_standard_rover_model,
)

__all__ = [
    # Parts catalog
    "ALL_PARTS",
    "CONNECTOR_DEFS",
    "ELECTRONIC_DEFS",
    "GEAR_DEFS",
    "ROD_DEFS",
    "WHEEL_DEFS",
    "KnexPartDef",
    "lookup_part",
    # Model & Geometry
    "DrivetrainGeometry",
    "KnexPartInstance",
    "KnexStudioModel",
    # Templates
    "create_sentry_turret_model",
    "create_standard_rover_model",
]
