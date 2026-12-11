# K'NEX Studio 3D CAD Integration (`knexflow cad`)

This module bridges **[K'NEX Studio](https://github.com/Ed-GPT/knex-studio)** (by Ed-GPT, live at [ed-gpt.github.io/knex-studio](https://ed-gpt.github.io/knex-studio/)) with **K'NEX Flow**.

While K'NEX Studio serves as the **mechanical 3D CAD modeling playground**, K'NEX Flow serves as the **software brain, compiler, and robotics control system**. Together, they form an end-to-end digital twin pipeline for educational robotics.

---

## Capabilities

1. **Digital Model Parsing & Serialization**:
   * Reads and parses standard K'NEX Studio model JSON files containing 3D coordinates, rotations, colors, and snap connections.
2. **Kinematic & Dimension Extraction**:
   * Inspects placed components to automatically calculate physical robot parameters:
     * **Wheel Diameter**: Detects medium ($54\,\text{mm}$), small ($35\,\text{mm}$), or large ($84\,\text{mm}$) wheel hubs.
     * **Track Width Gauge**: Computes lateral wheelbase distance between drive wheels along the X axis.
     * **Motor & Sensor Assignments**: Identifies drive motors (Port A / B) and sensor attachments (Distance Port 2, Bumper Port 1, Optical Port 3).
3. **Bill of Materials (BOM) & Weight Estimation**:
   * Generates a sorted inventory of physical rods, connectors, gears, wheels, and electronics required to construct the model, along with total mass estimates.
4. **Direct Bridge to ROS 2 & Kinematics**:
   * Automatically derives calibrated `BridgeConfig` and `DifferentialDriveKinematics` parameters from the 3D model, ensuring odometry dead-reckoning matches the student's physical chassis dimensions.
5. **Classroom Robot Templates**:
   * Synthesizes ready-to-open 3D CAD models (Standard Rover, Sentry Turret) that students can load directly into `ed-gpt.github.io/knex-studio`.

---

## CLI Usage

### 1. Generating 3D CAD Templates

Generate a standard classroom differential drive rover:
```bash
knexflow cad template --type rover --name "Classroom Rover" -o rover.json
```

Generate an autonomous sentry radar turret:
```bash
knexflow cad template --type turret --name "Sentry Turret" -o turret.json
```

Students can drag and drop or open `rover.json` directly in [K'NEX Studio](https://ed-gpt.github.io/knex-studio/) to view and edit the model in 3D!

### 2. Inspecting Models & Bill of Materials (BOM)

Inspect an existing K'NEX Studio JSON model:
```bash
knexflow cad inspect rover.json
```

Example Output:
```text
=== K'NEX Studio Model: Classroom Rover ===
Part Count: 18 | Estimated Weight: 411.4g

--- Extracted Robot Kinematics ---
Wheel Diameter:  54.0 mm (0.0540 m)
Track Width:     135.0 mm (0.1350 m)
Motor Ports:     Left = Port A, Right = Port B
Sensors:         Distance = Port 2, Bumper = Port 1
                 Light/Color = Port 3

--- Bill of Materials (BOM) ---
    4x  3D 4-Way Connector
    4x  Yellow Rod
    2x  K'NEX 12V/3V Geared Motor
    2x  Standard Medium Wheel (54mm)
    1x  8-Way Full Connector
    1x  Downward Light/Colour Sensor
    1x  K'NEX Control Box Brick
    1x  Push Button Touch Sensor
    1x  Red Rod
    1x  Ultrasonic Distance Sensor
```

### 3. Converting CAD Models to ROS 2 Configurations

Output launch flags derived directly from the physical CAD design:
```bash
knexflow cad to-ros rover.json
# Outputs: --wheel-dia 54.0 --track-width 135.0
```

Or export as full JSON configuration:
```bash
knexflow cad to-ros rover.json --json
```

---

## Python API Usage

```python
from knexflow_library.cad import (
    create_standard_rover_model,
    KnexStudioModel,
)
from knexflow_library.ros import KnexRosBridge, BridgeConfig

# Load or generate model
model = create_standard_rover_model("Classroom Bot")

# Extract physical dimensions
geom = model.extract_drivetrain_geometry()
print(f"Calibrated Wheelbase: {geom.track_width_mm} mm")

# Feed directly into ROS 2 Bridge
ros_config = BridgeConfig(**geom.to_ros_config())
bridge = KnexRosBridge(config=ros_config)
```

---

## Credits & Attribution

The 3D K'NEX CAD engine, part geometry, snapping rules, and `.knex` / `.knex.json` ecosystem integrated here and in `cad-viewer/` are built by **[Ed-GPT](https://github.com/Ed-GPT)** (Ed van der Molen) in **[Ed-GPT/knex-studio](https://github.com/Ed-GPT/knex-studio)** ([live editor](https://ed-gpt.github.io/knex-studio/)) under the **MIT License** ([`cad-viewer/vendor/knex-studio/LICENSE`](../cad-viewer/vendor/knex-studio/LICENSE)). See [../THIRD_PARTY_NOTICES.md](../THIRD_PARTY_NOTICES.md) for full third-party notices.
