"""Unit tests for K'NEX Studio 3D CAD model integration and kinematics extraction."""

from __future__ import annotations

import io
import json
import sys
import tempfile
import unittest
from pathlib import Path

from knexflow_library.__main__ import main
from knexflow_library.cad import (
    ALL_PARTS,
    DrivetrainGeometry,
    KnexPartInstance,
    KnexStudioModel,
    create_sentry_turret_model,
    create_standard_rover_model,
    lookup_part,
)


class TestKnexPartsCatalog(unittest.TestCase):
    """Test standard K'NEX parts catalog and dimensional accuracy."""

    def test_canonical_parts_lookup(self):
        blue_rod = lookup_part("rod_blue")
        self.assertIsNotNone(blue_rod)
        self.assertEqual(blue_rod.category, "rod")
        self.assertEqual(blue_rod.length_mm, 54.0)

        std_wheel = lookup_part("wheel_standard")
        self.assertIsNotNone(std_wheel)
        self.assertEqual(std_wheel.category, "wheel")
        self.assertEqual(std_wheel.diameter_mm, 54.0)

        small_wheel = lookup_part("wheel_small")
        self.assertEqual(small_wheel.diameter_mm, 35.0)

        ctrl_box = lookup_part("control_box")
        self.assertIsNotNone(ctrl_box)
        self.assertEqual(ctrl_box.category, "brick")

    def test_case_insensitive_lookup(self):
        p1 = lookup_part("Standard Medium Wheel (54mm)")
        self.assertIsNotNone(p1)
        self.assertEqual(p1.type_id, "wheel_standard")

        p2 = lookup_part("YELLOW ROD")
        self.assertIsNotNone(p2)
        self.assertEqual(p2.length_mm, 86.0)


class TestKnexStudioModel(unittest.TestCase):
    """Test model construction, BOM calculation, and kinematics extraction."""

    def test_standard_rover_geometry_extraction(self):
        rover = create_standard_rover_model("Test Rover")
        self.assertEqual(rover.name, "Test Rover")
        self.assertGreater(len(rover.parts), 10)

        # Check BOM
        bom = rover.bill_of_materials()
        self.assertIn("Standard Medium Wheel (54mm)", bom)
        self.assertEqual(bom["Standard Medium Wheel (54mm)"], 2)
        self.assertIn("K'NEX Control Box Brick", bom)
        self.assertEqual(bom["K'NEX Control Box Brick"], 1)

        # Check extracted kinematics
        geom = rover.extract_drivetrain_geometry()
        self.assertEqual(geom.wheel_diameter_mm, 54.0)
        self.assertEqual(geom.track_width_mm, 135.0)
        self.assertEqual(geom.wheel_count, 2)
        self.assertEqual(geom.left_motor_port, "A")
        self.assertEqual(geom.right_motor_port, "B")
        self.assertEqual(geom.distance_sensor_port, 2)
        self.assertEqual(geom.button_sensor_port, 1)
        self.assertEqual(geom.light_sensor_port, 3)
        self.assertGreater(geom.total_weight_grams, 100.0)

        # Check ROS configuration translation
        ros_cfg = geom.to_ros_config()
        self.assertAlmostEqual(ros_cfg["wheel_diameter_m"], 0.054)
        self.assertAlmostEqual(ros_cfg["track_width_m"], 0.135)
        self.assertEqual(ros_cfg["left_motor_port"], "A")
        self.assertEqual(ros_cfg["right_motor_port"], "B")
        self.assertEqual(ros_cfg["distance_port"], 2)

    def test_custom_wheel_and_track_width_extraction(self):
        model = KnexStudioModel("Custom Mini Bot")
        # Add small wheels (35mm) spaced at 100mm track width
        model.add_part(
            KnexPartInstance(
                id="w_left",
                part_type="wheel_small",
                x=-50.0,
                y=17.5,
                z=0.0,
                role="left_wheel",
            )
        )
        model.add_part(
            KnexPartInstance(
                id="w_right",
                part_type="wheel_small",
                x=50.0,
                y=17.5,
                z=0.0,
                role="right_wheel",
            )
        )
        geom = model.extract_drivetrain_geometry()
        self.assertEqual(geom.wheel_diameter_mm, 35.0)
        self.assertEqual(geom.track_width_mm, 100.0)

    def test_sentry_turret_template(self):
        turret = create_sentry_turret_model("Classroom Sentry")
        bom = turret.bill_of_materials()
        self.assertIn("Ultrasonic Distance Sensor", bom)
        self.assertIn("K'NEX 12V/3V Geared Motor", bom)

        geom = turret.extract_drivetrain_geometry()
        self.assertEqual(geom.distance_sensor_port, 2)
        self.assertEqual(geom.button_sensor_port, 1)

    def test_model_serialization_round_trip(self):
        rover = create_standard_rover_model("Export Rover")
        json_str = rover.to_json()
        data = json.loads(json_str)
        self.assertEqual(data["name"], "Export Rover")
        self.assertEqual(data["part_count"], len(rover.parts))

        # Reconstruct from JSON
        reconstructed = KnexStudioModel.from_json(json_str)
        self.assertEqual(reconstructed.name, "Export Rover")
        self.assertEqual(len(reconstructed.parts), len(rover.parts))

        # Test file save & load
        with tempfile.TemporaryDirectory() as tmpdir:
            file_path = Path(tmpdir) / "test_model.json"
            rover.save(file_path)
            self.assertTrue(file_path.exists())

            loaded = KnexStudioModel.from_file(file_path)
            self.assertEqual(len(loaded.parts), len(rover.parts))
            geom = loaded.extract_drivetrain_geometry()
            self.assertEqual(geom.wheel_diameter_mm, 54.0)


class TestKnexCadCli(unittest.TestCase):
    """Test CLI commands for knexflow cad."""

    def test_cli_template_generation(self):
        with tempfile.TemporaryDirectory() as tmpdir:
            rover_out = Path(tmpdir) / "rover.json"
            code = main([
                "cad", "template",
                "--type", "rover",
                "--name", "My Rover",
                "-o", str(rover_out),
            ])
            self.assertEqual(code, 0)
            self.assertTrue(rover_out.exists())

            # Inspect via CLI
            code_inspect = main(["cad", "inspect", str(rover_out)])
            self.assertEqual(code_inspect, 0)

            # Export to ROS via CLI
            code_ros = main(["cad", "to-ros", str(rover_out), "--json"])
            self.assertEqual(code_ros, 0)


if __name__ == "__main__":
    unittest.main()
