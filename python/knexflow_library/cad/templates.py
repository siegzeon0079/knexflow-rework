"""Pre-configured 3D CAD robot templates compatible with K'NEX Studio.

Generates complete digital models with authentic part hierarchies, coordinates,
and port mappings for classroom robotics kits.
"""

from __future__ import annotations

from .model import KnexPartInstance, KnexStudioModel


def create_standard_rover_model(name: str = "Standard Classroom Rover") -> KnexStudioModel:
    """Generate a digital 3D model for the canonical K'NEX differential drive rover.
    
    Chassis specifications:
        - Wheel diameter: 54.0 mm
        - Track width gauge: 135.0 mm (left wheel at x=-67.5, right wheel at x=+67.5)
        - Motor A: Left drive wheel
        - Motor B: Right drive wheel
        - Port 1: Front push-button touch bumper
        - Port 2: Forward-facing ultrasonic distance sensor
        - Port 3: Downward optical light/colour sensor
    """
    model = KnexStudioModel(
        name=name,
        metadata={
            "author": "K'NEX Flow CAD Subsystem",
            "kit": "K'NEX Education Robotics Building Set",
            "drivetrain": "differential_drive",
        },
    )

    # 1. Main Control Box Brick (centered)
    model.add_part(
        KnexPartInstance(
            id="brick_control_box",
            part_type="control_box",
            color="blue",
            x=0.0,
            y=30.0,
            z=0.0,
            role="brain",
        )
    )

    # 2. Drive Motors (Port A left, Port B right)
    model.add_part(
        KnexPartInstance(
            id="motor_left",
            part_type="motor_standard",
            color="grey",
            x=-45.0,
            y=20.0,
            z=0.0,
            port="A",
            role="left_motor",
        )
    )
    model.add_part(
        KnexPartInstance(
            id="motor_right",
            part_type="motor_standard",
            color="grey",
            x=45.0,
            y=20.0,
            z=0.0,
            port="B",
            role="right_motor",
        )
    )

    # 3. Drive Wheels (54mm medium wheels at 135mm track width)
    model.add_part(
        KnexPartInstance(
            id="wheel_left",
            part_type="wheel_standard",
            color="black",
            x=-67.5,
            y=27.0,
            z=0.0,
            port="A",
            role="left_wheel",
        )
    )
    model.add_part(
        KnexPartInstance(
            id="wheel_right",
            part_type="wheel_standard",
            color="black",
            x=67.5,
            y=27.0,
            z=0.0,
            port="B",
            role="right_wheel",
        )
    )

    # 4. Rear Caster / Skid Support
    model.add_part(
        KnexPartInstance(
            id="conn_rear_skid",
            part_type="conn_8way",
            color="white",
            x=0.0,
            y=15.0,
            z=-70.0,
            role="skid",
        )
    )

    # 5. Sensors
    model.add_part(
        KnexPartInstance(
            id="sensor_sonar",
            part_type="sensor_ultrasonic",
            color="black",
            x=0.0,
            y=45.0,
            z=80.0,
            port="2",
            role="distance",
        )
    )
    model.add_part(
        KnexPartInstance(
            id="sensor_bumper",
            part_type="sensor_button",
            color="grey",
            x=0.0,
            y=18.0,
            z=90.0,
            port="1",
            role="bumper",
        )
    )
    model.add_part(
        KnexPartInstance(
            id="sensor_optical",
            part_type="sensor_light_color",
            color="black",
            x=0.0,
            y=8.0,
            z=40.0,
            port="3",
            role="line_follower",
        )
    )

    # 6. Structural Chassis (Rods & Connectors)
    # Lateral crossbars
    model.add_part(KnexPartInstance(id="rod_axle_main", part_type="rod_red", color="red", x=0.0, y=27.0, z=0.0, role="axle"))
    model.add_part(KnexPartInstance(id="rod_front_cross", part_type="rod_yellow", color="yellow", x=0.0, y=27.0, z=45.0))
    model.add_part(KnexPartInstance(id="rod_rear_cross", part_type="rod_yellow", color="yellow", x=0.0, y=27.0, z=-45.0))

    # Longitudinal side beams
    model.add_part(KnexPartInstance(id="rod_side_left", part_type="rod_yellow", color="yellow", x=-45.0, y=27.0, z=0.0))
    model.add_part(KnexPartInstance(id="rod_side_right", part_type="rod_yellow", color="yellow", x=45.0, y=27.0, z=0.0))

    # Corner Connectors
    for i, (cx, cz) in enumerate([(-45.0, 45.0), (45.0, 45.0), (-45.0, -45.0), (45.0, -45.0)]):
        model.add_part(
            KnexPartInstance(
                id=f"conn_corner_{i+1}",
                part_type="conn_3d_purple",
                color="purple",
                x=cx,
                y=27.0,
                z=cz,
                role="chassis_frame",
            )
        )

    return model


def create_sentry_turret_model(name: str = "Perimeter Sentry Turret") -> KnexStudioModel:
    """Generate a digital 3D model for an autonomous scanning radar turret."""
    model = KnexStudioModel(
        name=name,
        metadata={
            "author": "K'NEX Flow CAD Subsystem",
            "kit": "K'NEX Education Robotics Building Set",
            "mechanism": "pan_turret",
        },
    )

    # Control Box Base
    model.add_part(KnexPartInstance(id="brick_control_box", part_type="control_box", color="blue", x=0.0, y=20.0, z=0.0, role="brain"))

    # Turret Pan Motor (Port A)
    model.add_part(KnexPartInstance(id="motor_pan", part_type="motor_standard", color="grey", x=0.0, y=55.0, z=0.0, port="A", role="pan_motor"))

    # Scanning Ultrasonic Sensor (Port 2)
    model.add_part(KnexPartInstance(id="sensor_radar", part_type="sensor_ultrasonic", color="black", x=0.0, y=85.0, z=15.0, port="2", role="radar"))

    # Touch Reset Button (Port 1)
    model.add_part(KnexPartInstance(id="sensor_btn", part_type="sensor_button", color="grey", x=30.0, y=25.0, z=40.0, port="1", role="trigger"))

    # Tripod Leg Bracing
    for i, angle_deg in enumerate([0, 120, 240]):
        model.add_part(
            KnexPartInstance(
                id=f"rod_leg_{i+1}",
                part_type="rod_grey",
                color="grey",
                x=0.0,
                y=10.0,
                z=0.0,
                ry=float(angle_deg),
                role="tripod_leg",
            )
        )

    return model
