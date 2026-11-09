"""Default visualization configurations for ROS 2 tools (RViz2 and Foxglove Studio).

Provides ready-to-use classroom configurations displaying robot odometry paths,
TF coordinate trees (odom -> base_footprint -> sonar_link), and ultrasonic range cones.
"""

from __future__ import annotations

import json
from pathlib import Path


def generate_rviz2_config() -> str:
    """Generate an RViz2 configuration file formatted in YAML."""
    return """Panels:
  - Class: rviz_common/Displays
    Help Height: 78
    Name: Displays
    Property Tree Widget:
      Expanded:
        - /Global Options1
        - /Status1
        - /TF1
        - /Odometry1
        - /Range1
      Splitter Ratio: 0.5
    Tree Height: 557
Visualization Manager:
  Class: ""
  Displays:
    - Alpha: 0.5
      Cell Size: 0.5
      Class: rviz_default_plugins/Grid
      Color: 160; 160; 164
      Enabled: true
      Line Style:
        Line Width: 0.03
        Value: Lines
      Name: Grid
      Normal Cell Count: 0
      Offset:
        X: 0
        Y: 0
        Z: 0
      Plane: XY
      Plane Cell Count: 20
      Reference Frame: odom
      Value: true
    - Class: rviz_default_plugins/TF
      Enabled: true
      Frame Timeout: 15
      Frames:
        All Enabled: true
      Marker Scale: 0.5
      Name: TF
      Show Arrows: true
      Show Axes: true
      Show Names: true
      Tree:
        odom:
          base_footprint:
            sonar_link:
              {}
      Update Interval: 0
      Value: true
    - Angle Tolerance: 0.1
      Class: rviz_default_plugins/Odometry
      Covariance:
        Orientation:
          Alpha: 0.5
          Color: 255; 255; 0
          Color Style: Unique
          Frame: Local
          Offset: 0
          Scale: 1
          Value: true
        Position:
          Alpha: 0.3
          Color: 204; 51; 204
          Scale: 1
          Value: true
        Value: true
      Enabled: true
      Keep: 100
      Length: 0.3
      Name: Odometry
      Position Tolerance: 0.1
      Shape:
        Alpha: 1
        Axes Length: 0.2
        Axes Radius: 0.02
        Color: 0; 180; 255
        Head Length: 0.05
        Head Radius: 0.03
        Shaft Length: 0.15
        Shaft Radius: 0.015
        Value: Arrow
      Topic:
        Depth: 5
        Durability Policy: Volatile
        History Policy: Keep Last
        Reliability Policy: Reliable
        Value: /odom
      Value: true
    - Buffer Length: 1
      Class: rviz_default_plugins/Range
      Color: 0; 255; 100
      Enabled: true
      Name: Range
      Topic:
        Depth: 5
        Durability Policy: Volatile
        History Policy: Keep Last
        Reliability Policy: Reliable
        Value: /range
      Value: true
  Enabled: true
  Global Options:
    Background Color: 48; 48; 48
    Fixed Frame: odom
    Frame Rate: 30
  Name: root
  Tools:
    - Class: rviz_default_plugins/Interact
      Hide Inactive Objects: true
    - Class: rviz_default_plugins/MoveCamera
    - Class: rviz_default_plugins/Select
  Transformation:
    Current:
      Class: rviz_default_plugins/TF
  Value: true
  Views:
    Current:
      Class: rviz_default_plugins/Orbit
      Distance: 3.5
      Focal Point:
        X: 0.0
        Y: 0.0
        Z: 0.0
      Focal Shape Fixed Size: true
      Focal Shape Size: 0.05
      Invert Z Axis: false
      Name: Current View
      Near Clip Distance: 0.01
      Pitch: 0.65
      Target Frame: odom
      Value: Orbit (rviz)
      Yaw: 0.78
"""


def generate_foxglove_layout() -> dict:
    """Generate a Foxglove Studio educational layout JSON dictionary."""
    return {
        "configById": {
            "3D!1": {
                "cameraState": {
                    "distance": 3.0,
                    "perspective": True,
                    "phi": 60,
                    "target": [0, 0, 0],
                    "thetaOffset": 45,
                },
                "followMode": "follow-pose",
                "followTf": "base_footprint",
                "layers": {
                    "grid": {"layerId": "foxglove.Grid", "size": 10, "divisions": 10},
                },
                "topics": {
                    "/odom": {"visible": True},
                    "/range": {"visible": True},
                    "/tf": {"visible": True},
                },
            },
            "Teleop!2": {
                "topic": "/cmd_vel",
                "publishRate": 10,
                "up": {"linear": {"x": 0.2, "y": 0, "z": 0}, "angular": {"x": 0, "y": 0, "z": 0}},
                "down": {"linear": {"x": -0.2, "y": 0, "z": 0}, "angular": {"x": 0, "y": 0, "z": 0}},
                "left": {"linear": {"x": 0, "y": 0, "z": 0}, "angular": {"x": 0, "y": 0, "z": 1.5}},
                "right": {"linear": {"x": 0, "y": 0, "z": 0}, "angular": {"x": 0, "y": 0, "z": -1.5}},
            },
            "Diagnostics!3": {
                "topic": "/diagnostics",
            },
        },
        "globalVariables": {},
        "userNodes": {},
        "playbackConfig": {
            "speed": 1,
        },
        "layout": {
            "first": "3D!1",
            "second": {
                "first": "Teleop!2",
                "second": "Diagnostics!3",
                "direction": "horizontal",
                "splitPercentage": 50,
            },
            "direction": "vertical",
            "splitPercentage": 65,
        },
    }


def export_rviz_config(output_path: str | Path) -> Path:
    """Export the RViz2 configuration file to disk."""
    p = Path(output_path)
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_text(generate_rviz2_config(), encoding="utf-8")
    return p


def export_foxglove_layout(output_path: str | Path) -> Path:
    """Export the Foxglove Studio configuration file to disk."""
    p = Path(output_path)
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_text(json.dumps(generate_foxglove_layout(), indent=2), encoding="utf-8")
    return p
