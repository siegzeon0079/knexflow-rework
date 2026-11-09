"""Standard K'NEX part catalog, dimensions, and color specifications.

Defines calibrated physical dimensions for rods, connectors, wheels, gears, and motors
compatible with K'NEX Studio CAD models and K'NEX Flow kinematics.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Dict, Optional


@dataclass(frozen=True)
class KnexPartDef:
    """Canonical definition of a physical K'NEX component."""
    type_id: str
    category: str  # 'rod', 'connector', 'wheel', 'gear', 'motor', 'sensor', 'brick'
    name: str
    default_color: str
    length_mm: float = 0.0
    diameter_mm: float = 0.0
    slots: int = 0
    teeth: int = 0
    weight_grams: float = 0.0


# Standard K'NEX Rods with official geometric lengths
ROD_DEFS: Dict[str, KnexPartDef] = {
    "rod_green": KnexPartDef("rod_green", "rod", "Green Rod", "green", length_mm=16.0, weight_grams=0.5),
    "rod_white": KnexPartDef("rod_white", "rod", "White Rod", "white", length_mm=32.0, weight_grams=1.0),
    "rod_blue": KnexPartDef("rod_blue", "rod", "Blue Rod", "blue", length_mm=54.0, weight_grams=1.8),
    "rod_yellow": KnexPartDef("rod_yellow", "rod", "Yellow Rod", "yellow", length_mm=86.0, weight_grams=2.8),
    "rod_red": KnexPartDef("rod_red", "rod", "Red Rod", "red", length_mm=130.0, weight_grams=4.2),
    "rod_grey": KnexPartDef("rod_grey", "rod", "Grey Rod", "grey", length_mm=190.0, weight_grams=6.1),
}

# Standard K'NEX Planar and 3D Connectors
CONNECTOR_DEFS: Dict[str, KnexPartDef] = {
    "conn_1way": KnexPartDef("conn_1way", "connector", "1-Way Connector", "grey", slots=1),
    "conn_2way_straight": KnexPartDef("conn_2way_straight", "connector", "2-Way Straight Connector", "brown", slots=2),
    "conn_2way_angle": KnexPartDef("conn_2way_angle", "connector", "2-Way Angle (V) Connector", "orange", slots=2),
    "conn_3way": KnexPartDef("conn_3way", "connector", "3-Way Connector", "red", slots=3),
    "conn_4way": KnexPartDef("conn_4way", "connector", "4-Way Connector", "green", slots=4),
    "conn_5way": KnexPartDef("conn_5way", "connector", "5-Way Connector", "yellow", slots=5),
    "conn_8way": KnexPartDef("conn_8way", "connector", "8-Way Full Connector", "white", slots=8),
    "conn_3d_purple": KnexPartDef("conn_3d_purple", "connector", "3D 4-Way Connector", "purple", slots=4),
    "conn_3d_blue": KnexPartDef("conn_3d_blue", "connector", "3D 7-Way Connector", "blue", slots=7),
}

# Standard K'NEX Wheels and Tires
WHEEL_DEFS: Dict[str, KnexPartDef] = {
    "wheel_small": KnexPartDef("wheel_small", "wheel", "Small Wheel Hub (35mm)", "grey", diameter_mm=35.0, weight_grams=6.5),
    "wheel_standard": KnexPartDef("wheel_standard", "wheel", "Standard Medium Wheel (54mm)", "black", diameter_mm=54.0, weight_grams=14.0),
    "wheel_large": KnexPartDef("wheel_large", "wheel", "Large Racing Wheel (84mm)", "black", diameter_mm=84.0, weight_grams=28.0),
}

# Standard K'NEX Gears
GEAR_DEFS: Dict[str, KnexPartDef] = {
    "gear_red": KnexPartDef("gear_red", "gear", "Red Small Crown Gear (14T)", "red", diameter_mm=18.0, teeth=14),
    "gear_yellow": KnexPartDef("gear_yellow", "gear", "Yellow Medium Spur Gear (34T)", "yellow", diameter_mm=38.0, teeth=34),
    "gear_blue": KnexPartDef("gear_blue", "gear", "Blue Large Crown Gear (84T)", "blue", diameter_mm=82.0, teeth=84),
}

# Electronics & Robotics Bricks
ELECTRONIC_DEFS: Dict[str, KnexPartDef] = {
    "control_box": KnexPartDef("control_box", "brick", "K'NEX Control Box Brick", "blue", length_mm=120.0, weight_grams=220.0),
    "motor_standard": KnexPartDef("motor_standard", "motor", "K'NEX 12V/3V Geared Motor", "grey", length_mm=60.0, weight_grams=55.0),
    "sensor_ultrasonic": KnexPartDef("sensor_ultrasonic", "sensor", "Ultrasonic Distance Sensor", "black", length_mm=45.0, weight_grams=18.0),
    "sensor_button": KnexPartDef("sensor_button", "sensor", "Push Button Touch Sensor", "grey", length_mm=25.0, weight_grams=8.0),
    "sensor_light_color": KnexPartDef("sensor_light_color", "sensor", "Downward Light/Colour Sensor", "black", length_mm=35.0, weight_grams=12.0),
}

ALL_PARTS: Dict[str, KnexPartDef] = {
    **ROD_DEFS,
    **CONNECTOR_DEFS,
    **WHEEL_DEFS,
    **GEAR_DEFS,
    **ELECTRONIC_DEFS,
}


def lookup_part(type_id_or_name: str) -> Optional[KnexPartDef]:
    """Find a canonical K'NEX part definition by type ID or common name."""
    clean = type_id_or_name.strip().lower().replace(" ", "_").replace("-", "_")
    if clean in ALL_PARTS:
        return ALL_PARTS[clean]
    for p in ALL_PARTS.values():
        if p.name.lower() == type_id_or_name.strip().lower():
            return p
    return None
