import base64
import hashlib
import json
import sys
import struct
import tempfile
import unittest
from datetime import datetime
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "python"))

import knexflow_library as library
from knexflow_library.packages import SOUND_AREA_CAPACITY


def create_sound_area():
    area = bytearray(SOUND_AREA_CAPACITY)
    area[:5] = bytes((0xCF, 0xFF, 0xFF, 0, 0))
    area[5:23] = b"\xff" * 18
    area[23:26] = (40).to_bytes(3, "little")
    area[26:29] = (42).to_bytes(3, "little")
    area[29:35] = b"\xff" * 6
    area[35:37] = (1).to_bytes(2, "big")
    area[40:43] = b"\x01\x02\x03"
    checksum_offset = 37
    checksum = sum(area) & 0xFFFFFF
    area[checksum_offset : checksum_offset + 3] = checksum.to_bytes(3, "big")
    return bytes(area), checksum


def make_manifest():
    return {
        "name": "Test package",
        "compiler": "official",
        "controlProgram": base64.b64encode(bytes(32768)).decode("ascii"),
        "controlProgramLength": 200,
        "imageArea": base64.b64encode(bytes(32768)).decode("ascii"),
        "imageLength": 0,
        "motorPorts": ["A"],
    }


class MockHidTransport:
    def __init__(self):
        self.sent = []
        self.responses = []
        self.raw_reports_remaining = 0

    def send_report(self, report):
        self.sent.append(report)
        if self.raw_reports_remaining:
            self.raw_reports_remaining -= 1
            if self.raw_reports_remaining == 0:
                self.responses.append(self._ack())
            return
        if report[:2] == b"\x4d\x43":
            self.responses.append(self._ack())
        elif report[:2] == b"\x4d\x44":
            if report[2] == 0 or report[2] == 3:
                self.responses.append(self._ack())
            elif report[2] == 2:
                self.raw_reports_remaining = 4
        elif report[:2] == b"\x4d\x41":
            self.responses.append(self._ack(slot_present=True))

    @staticmethod
    def _ack(slot_present=False):
        return bytes((0xFF, 0x4F, int(slot_present))) + bytes(61)

    def receive_report(self, timeout_ms):
        del timeout_ms
        return self.responses.pop(0) if self.responses else None


class PortablePackageTests(unittest.TestCase):
    def test_python_compiler_matches_official_numeric_conditional_fixtures(self):
        fixture_dir = (
            Path(__file__).resolve().parents[1]
            / "fixtures"
            / "compiler"
        )
        cases = (
            ("if-numeric-true-branch-only", "If Numeric Then", []),
            (
                "if-numeric-two-branches-no-continuation",
                "If Numeric Both Branches",
                [],
            ),
            (
                "if-numeric-both-branches-with-continuation",
                "Numeric If Branches",
                [],
            ),
            (
                "if-numeric-true-branch-with-continuation",
                "Numeric If Then",
                [],
            ),
            (
                "if-numeric-motor-then-wait-else-stop",
                "Numeric If Motor Branch",
                ["A"],
            ),
        )
        for stem, name, motor_ports in cases:
            with self.subTest(fixture=stem):
                official = library.CompiledProgram.from_manifest(
                    json.loads(
                        (fixture_dir / f"{stem}.official.json").read_text(
                            encoding="utf-8"
                        )
                    )
                )
                header_date = official.control_program[65:71]
                compiled = library.CompiledProgram.from_manifest(
                    library.compile_workspace(
                        (fixture_dir / f"{stem}.xml").read_text(
                            encoding="utf-8"
                        ),
                        name,
                        compiled_at=datetime(
                            2000 + header_date[0],
                            header_date[1],
                            header_date[2],
                            header_date[3],
                            header_date[4],
                            header_date[5],
                        ),
                    )
                )
                self.assertEqual(
                    compiled.control_program, official.control_program
                )
                self.assertEqual(
                    compiled.control_program_length,
                    official.control_program_length,
                )
                self.assertEqual(compiled.metadata["motorPorts"], motor_ports)
                self.assertIn(
                    "knex_if_variable", compiled.metadata["supportedBlocks"]
                )

    def test_python_compiler_matches_official_runtime_variable_fixtures(self):
        fixture_dir = (
            Path(__file__).resolve().parents[1]
            / "fixtures"
            / "compiler"
        )
        cases = (
            ("if-variable-assignment-then-wait-else-wait", "If Variable Assignment"),
            ("if-multiple-variable-assignments", "If Multiple Variable Assignments"),
            ("if-variable-reassignment-arithmetic", "If Variable Reassignment Arithmetic"),
        )
        for stem, name in cases:
            with self.subTest(fixture=stem):
                official = library.CompiledProgram.from_manifest(
                    json.loads(
                        (fixture_dir / f"{stem}.official.json").read_text(
                            encoding="utf-8"
                        )
                    )
                )
                header_date = official.control_program[65:71]
                compiled = library.CompiledProgram.from_manifest(
                    library.compile_workspace(
                        (fixture_dir / f"{stem}.xml").read_text(encoding="utf-8"),
                        name,
                        compiled_at=datetime(
                            2000 + header_date[0],
                            header_date[1],
                            header_date[2],
                            header_date[3],
                            header_date[4],
                            header_date[5],
                        ),
                    )
                )

                self.assertEqual(compiled.control_program, official.control_program)
                self.assertEqual(
                    compiled.control_program_length, official.control_program_length
                )
                self.assertIn("knex_variable_set", compiled.metadata["supportedBlocks"])
                self.assertIn("knex_if_variable", compiled.metadata["supportedBlocks"])

    def test_python_compiler_matches_official_output_value_fixtures(self):
        fixture_dir = (
            Path(__file__).resolve().parents[1]
            / "fixtures"
            / "compiler"
        )
        cases = (
            ("output-value-ch0-red-wait", "Output Red Wait", [0], [], []),
            ("output-value-ch0-ch1-sequence", "Output Channels 0 and 1", [0, 1], [], []),
            ("output-value-all-colors", "Output Colors Cycle", [0, 1], [], []),
            ("if-distance-output-branches", "Distance Output Branches", [0], [1], []),
        )
        for stem, name, expected_outputs, expected_sensors, expected_motors in cases:
            with self.subTest(fixture=stem):
                official = library.CompiledProgram.from_manifest(
                    json.loads(
                        (fixture_dir / f"{stem}.official.json").read_text(
                            encoding="utf-8"
                        )
                    )
                )
                header_date = official.control_program[65:71]
                compiled = library.CompiledProgram.from_manifest(
                    library.compile_workspace(
                        (fixture_dir / f"{stem}.xml").read_text(encoding="utf-8"),
                        name,
                        compiled_at=datetime(
                            2000 + header_date[0],
                            header_date[1],
                            header_date[2],
                            header_date[3],
                            header_date[4],
                            header_date[5],
                        ),
                    )
                )

                self.assertEqual(compiled.control_program, official.control_program)
                self.assertEqual(
                    compiled.control_program_length, official.control_program_length
                )
                self.assertEqual(compiled.metadata["outputChannels"], expected_outputs)
                self.assertEqual(compiled.metadata["motorPorts"], expected_motors)
                self.assertEqual(compiled.metadata["sensorPorts"], expected_sensors)
                self.assertIn("knex_output_value", compiled.metadata["supportedBlocks"])

    def test_python_compiler_matches_official_button_conditional_fixtures(self):
        fixture_dir = (
            Path(__file__).resolve().parents[1]
            / "fixtures"
            / "compiler"
        )
        cases = (
            ("if-button-pressed-port-1", "Button Pressed Port 1", 1, []),
            ("if-button-released-port-3", "Button Released Port 3", 3, []),
            ("if-button-motor-branch-port-2", "Button Motor Port 2", 2, ["A"]),
            ("if-button-not-equal-port-6", "Button Not Equal Port 6", 6, []),
        )
        for stem, name, port, motor_ports in cases:
            with self.subTest(fixture=stem):
                official = library.CompiledProgram.from_manifest(
                    json.loads(
                        (fixture_dir / f"{stem}.official.json").read_text(
                            encoding="utf-8"
                        )
                    )
                )
                header_date = official.control_program[65:71]
                compiled = library.CompiledProgram.from_manifest(
                    library.compile_workspace(
                        (fixture_dir / f"{stem}.xml").read_text(encoding="utf-8"),
                        name,
                        compiled_at=datetime(
                            2000 + header_date[0],
                            header_date[1],
                            header_date[2],
                            header_date[3],
                            header_date[4],
                            header_date[5],
                        ),
                    )
                )

                self.assertEqual(compiled.control_program, official.control_program)
                self.assertEqual(
                    compiled.control_program_length, official.control_program_length
                )
                self.assertEqual(compiled.metadata["sensorPorts"], [port])
                self.assertEqual(compiled.metadata["motorPorts"], motor_ports)
                self.assertEqual(
                    compiled.metadata["sensorRequirements"],
                    [{
                        "port": port,
                        "sensorId": 3,
                        "type": "push-button",
                        "units": None,
                    }],
                )
                self.assertIn(
                    "knex_if_boolean", compiled.metadata["supportedBlocks"]
                )

    def test_python_compiler_matches_official_distance_condition_fixture(self):
        fixture_dir = (
            Path(__file__).resolve().parents[1]
            / "fixtures"
            / "compiler"
        )
        cases = (
            ("if-distance-waits-port-1", "Distance If Waits Port 1", 1, False),
            ("if-distance-greater-equal-port-4", "Distance If GE Port 4", 4, False),
            (
                "if-distance-variable-threshold-port-2",
                "Distance Variable Threshold Port 2",
                2,
                True,
            ),
            ("if-distance-less-equal-port-6", "Distance Less Equal Port 6", 6, False),
            ("if-distance-not-equal-port-3", "Distance Not Equal Port 3", 3, False),
            ("if-distance-equal-port-1", "Distance Equal Port 1", 1, False),
            ("if-distance-greater-port-5", "Distance Greater Port 5", 5, False),
            (
                "if-distance-variable-arithmetic-threshold-port-2",
                "Distance Variable Arithmetic Threshold",
                2,
                True,
            ),
            (
                "if-distance-waits-with-continuation-port-3",
                "Distance Waits Continuation Port 3",
                3,
                False,
            ),
            (
                "if-distance-motor-then-wait-stop-all",
                "Distance Motor Then Wait Stop All",
                2,
                False,
            ),
        )
        for stem, name, port, has_variable in cases:
            with self.subTest(fixture=stem):
                official = library.CompiledProgram.from_manifest(
                    json.loads(
                        (fixture_dir / f"{stem}.official.json").read_text(
                            encoding="utf-8"
                        )
                    )
                )
                header_date = official.control_program[65:71]
                compiled = library.CompiledProgram.from_manifest(
                    library.compile_workspace(
                        (fixture_dir / f"{stem}.xml").read_text(encoding="utf-8"),
                        name,
                        compiled_at=datetime(
                            2000 + header_date[0],
                            header_date[1],
                            header_date[2],
                            header_date[3],
                            header_date[4],
                            header_date[5],
                        ),
                    )
                )

                self.assertEqual(compiled.control_program, official.control_program)
                self.assertEqual(
                    compiled.control_program_length, official.control_program_length
                )
                self.assertEqual(compiled.metadata["sensorPorts"], [port])
                expected_motor_ports = (
                    ["A"] if stem == "if-distance-motor-then-wait-stop-all" else []
                )
                self.assertEqual(compiled.metadata["motorPorts"], expected_motor_ports)
                self.assertEqual(
                    compiled.metadata["sensorRequirements"],
                    [{
                        "port": port,
                        "sensorId": 1,
                        "type": "distance",
                        "units": "mm",
                    }],
                )
                self.assertIn(
                    "knex_if_sensor_distance", compiled.metadata["supportedBlocks"]
                )
                self.assertEqual(
                    "knex_variable_set" in compiled.metadata["supportedBlocks"],
                    has_variable,
                )

    def test_python_compiler_matches_official_distance_motor_branch_fixtures(self):
        fixture_dir = (
            Path(__file__).resolve().parents[1]
            / "fixtures"
            / "compiler"
        )
        cases = (
            (
                "if-distance-rotation-then-wait-stop-all",
                "Distance Rotation Then Wait Stop All",
                ["A"],
                [2],
            ),
            (
                "if-distance-rotation-else-wait-stop-all",
                "Distance Rotation Else Wait Stop All",
                ["D"],
                [4],
            ),
            (
                "if-distance-motor-pair-rotations-then-stop-all",
                "Distance Pair Rotations Then Stop All",
                ["A", "D"],
                [3],
            ),
            (
                "if-distance-motor-pair-continuous-else-stop-all",
                "Distance Pair Continuous Else Stop All",
                ["B", "C"],
                [5],
            ),
            (
                "if-distance-rotation-then-wait-stop-all-port-b",
                "Distance Rotation Then Wait Stop All B",
                ["B"],
                [6],
            ),
        )
        for stem, name, motor_ports, sensor_ports in cases:
            with self.subTest(fixture=stem):
                official = library.CompiledProgram.from_manifest(
                    json.loads(
                        (fixture_dir / f"{stem}.official.json").read_text(
                            encoding="utf-8"
                        )
                    )
                )
                header_date = official.control_program[65:71]
                compiled = library.CompiledProgram.from_manifest(
                    library.compile_workspace(
                        (fixture_dir / f"{stem}.xml").read_text(encoding="utf-8"),
                        name,
                        compiled_at=datetime(
                            2000 + header_date[0],
                            header_date[1],
                            header_date[2],
                            header_date[3],
                            header_date[4],
                            header_date[5],
                        ),
                    )
                )

                self.assertEqual(compiled.control_program, official.control_program)
                self.assertEqual(
                    compiled.control_program_length, official.control_program_length
                )
                self.assertEqual(compiled.metadata["motorPorts"], motor_ports)
                self.assertEqual(compiled.metadata["sensorPorts"], sensor_ports)

    def test_python_compiler_matches_official_bounded_repeat_fixture(self):
        fixture_dir = (
            Path(__file__).resolve().parents[1]
            / "fixtures"
            / "compiler"
        )
        stem = "repeat-wait-1-twice-then-wait-2"
        official = library.CompiledProgram.from_manifest(
            json.loads(
                (fixture_dir / f"{stem}.official.json").read_text(
                    encoding="utf-8"
                )
            )
        )
        header_date = official.control_program[65:71]
        compiled = library.CompiledProgram.from_manifest(
            library.compile_workspace(
                (fixture_dir / f"{stem}.xml").read_text(encoding="utf-8"),
                "Repeat Test",
                compiled_at=datetime(
                    2000 + header_date[0],
                    header_date[1],
                    header_date[2],
                    header_date[3],
                    header_date[4],
                    header_date[5],
                ),
            )
        )

        self.assertEqual(compiled.control_program, official.control_program)
        self.assertEqual(
            compiled.control_program_length, official.control_program_length
        )
        self.assertIn("knex_repeat", compiled.metadata["supportedBlocks"])

    def test_python_compiler_matches_official_coordinated_motor_fixtures(self):
        fixture_dir = (
            Path(__file__).resolve().parents[1]
            / "fixtures"
            / "compiler"
        )
        cases = (
            (
                "motor-pair-a-forward-d-reverse-rotations",
                "Motor Pair A/D Rotations",
                ["A", "D"],
                3,
                9,
            ),
            (
                "motor-pair-b-reverse-c-forward-continuous",
                "Motor Pair B/C Continuous",
                ["B", "C"],
                1,
                0,
            ),
        )
        for stem, name, ports, action, wait_for_motors in cases:
            with self.subTest(fixture=stem):
                official = library.CompiledProgram.from_manifest(
                    json.loads(
                        (fixture_dir / f"{stem}.official.json").read_text(
                            encoding="utf-8"
                        )
                    )
                )
                header_date = official.control_program[65:71]
                compiled = library.CompiledProgram.from_manifest(
                    library.compile_workspace(
                        (fixture_dir / f"{stem}.xml").read_text(encoding="utf-8"),
                        name,
                        compiled_at=datetime(
                            2000 + header_date[0],
                            header_date[1],
                            header_date[2],
                            header_date[3],
                            header_date[4],
                            header_date[5],
                        ),
                    )
                )
                self.assertEqual(
                    compiled.control_program, official.control_program
                )
                self.assertEqual(
                    compiled.control_program_length,
                    official.control_program_length,
                )
                self.assertEqual(compiled.metadata["motorPorts"], ports)
                self.assertEqual(compiled.control_program[142], action)
                self.assertEqual(compiled.control_program[149], wait_for_motors)
                self.assertIn(
                    "knex_motor_pair", compiled.metadata["supportedBlocks"]
                )

    def test_python_compiler_matches_official_motor_rotation_fixture(self):
        fixture_dir = (
            Path(__file__).resolve().parents[1]
            / "fixtures"
            / "compiler"
        )
        official = library.CompiledProgram.from_manifest(
            json.loads(
                (fixture_dir / "motor-a-reverse-rotations-2.official.json").read_text(
                    encoding="utf-8"
                )
            )
        )
        header_date = official.control_program[65:71]
        compiled_at = datetime(
            2000 + header_date[0],
            header_date[1],
            header_date[2],
            header_date[3],
            header_date[4],
            header_date[5],
        )
        compiled = library.CompiledProgram.from_manifest(
            library.compile_workspace(
                (fixture_dir / "motor-a-reverse-rotations-2.xml").read_text(
                    encoding="utf-8"
                ),
                "Motor A Reverse Rotations 2",
                compiled_at=compiled_at,
            )
        )

        self.assertEqual(compiled.control_program, official.control_program)
        self.assertEqual(
            compiled.control_program_length, official.control_program_length
        )
        self.assertEqual(compiled.metadata["motorPorts"], ["A"])
        self.assertIn("knex_motor_rotations", compiled.metadata["supportedBlocks"])
        self.assertEqual(compiled.control_program[142], 3)
        self.assertEqual(compiled.control_program[152], 2)

    def test_python_compiler_matches_official_arithmetic_expression_fixture(self):
        fixture_dir = (
            Path(__file__).resolve().parents[1]
            / "fixtures"
            / "compiler"
        )
        official = library.CompiledProgram.from_manifest(
            json.loads(
                (fixture_dir / "expression-arithmetic.official.json").read_text(
                    encoding="utf-8"
                )
            )
        )
        header_date = official.control_program[65:71]
        compiled_at = datetime(
            2000 + header_date[0],
            header_date[1],
            header_date[2],
            header_date[3],
            header_date[4],
            header_date[5],
        )
        compiled = library.CompiledProgram.from_manifest(
            library.compile_workspace(
                (fixture_dir / "expression-arithmetic.xml").read_text(
                    encoding="utf-8"
                ),
                "Expression Arithmetic",
                compiled_at=compiled_at,
            )
        )

        self.assertEqual(compiled.control_program, official.control_program)
        self.assertEqual(
            compiled.control_program_length, official.control_program_length
        )
        self.assertEqual(compiled.metadata["motorPorts"], ["A"])

    def test_python_compiler_matches_official_fixtures_for_motor_ports_b_and_c(self):
        fixture_dir = (
            Path(__file__).resolve().parents[1]
            / "fixtures"
            / "compiler"
        )
        cases = (
            ("motor-b-forward-1", "Motor B Forward 1", "B", 1, 1),
            ("motor-c-forward-100", "Motor C Forward 100", "C", 2, 100),
        )
        for stem, name, port, port_index, speed in cases:
            with self.subTest(port=port):
                manifest = json.loads(
                    (fixture_dir / f"{stem}.official.json").read_text(
                        encoding="utf-8"
                    )
                )
                official = library.CompiledProgram.from_manifest(manifest)
                header_date = official.control_program[65:71]
                compiled_at = datetime(
                    2000 + header_date[0],
                    header_date[1],
                    header_date[2],
                    header_date[3],
                    header_date[4],
                    header_date[5],
                )
                workspace_xml = (fixture_dir / f"{stem}.xml").read_text(
                    encoding="utf-8"
                )
                compiled = library.CompiledProgram.from_manifest(
                    library.compile_workspace(
                        workspace_xml, name, compiled_at=compiled_at
                    )
                )
                self.assertEqual(compiled.control_program, official.control_program)
                self.assertEqual(
                    compiled.control_program_length,
                    official.control_program_length,
                )
                self.assertEqual(compiled.metadata["motorPorts"], [port])
                self.assertEqual(official.metadata["motorPorts"], [port])
                self.assertEqual(compiled.control_program[40 + port_index], 16)
                code = compiled.control_program[136:compiled.control_program_length]
                self.assertIn(struct.pack(">f", float(speed)), code)

    def test_python_compiler_matches_official_reverse_motor_port_d_fixture(self):
        fixture_dir = (
            Path(__file__).resolve().parents[1]
            / "fixtures"
            / "compiler"
        )
        workspace_xml = (
            fixture_dir / "motor-d-reverse-55.xml"
        ).read_text(encoding="utf-8")
        official = library.CompiledProgram.from_manifest(
            json.loads(
                (fixture_dir / "motor-d-reverse-55.official.json").read_text(
                    encoding="utf-8"
                )
            )
        )
        compiled = library.CompiledProgram.from_manifest(
            library.compile_workspace(
                workspace_xml,
                "Motor D Reverse 55",
                compiled_at=datetime(2026, 11, 2, 21, 29, 15),
            )
        )

        self.assertEqual(compiled.control_program, official.control_program)
        self.assertEqual(
            compiled.control_program_length, official.control_program_length
        )
        self.assertEqual(compiled.metadata["motorPorts"], ["D"])
        self.assertEqual(compiled.metadata["motorPorts"], official.metadata["motorPorts"])
        self.assertEqual(compiled.control_program[43], 16)

    def test_python_compiler_matches_official_constant_motor_fixture(self):
        fixture_dir = (
            Path(__file__).resolve().parents[1]
            / "fixtures"
            / "compiler"
        )
        workspace_xml = (
            fixture_dir / "motor-a-forward-30.xml"
        ).read_text(encoding="utf-8")
        official = library.CompiledProgram.from_manifest(
            json.loads(
                (fixture_dir / "motor-a-forward-30.official.json").read_text(
                    encoding="utf-8"
                )
            )
        )
        compiled = library.CompiledProgram.from_manifest(
            library.compile_workspace(
                workspace_xml,
                "Motor A Forward 30",
                compiled_at=datetime(2026, 11, 2, 21, 27, 7),
            )
        )

        self.assertEqual(compiled.control_program, official.control_program)
        self.assertEqual(
            compiled.control_program_length, official.control_program_length
        )
        self.assertEqual(compiled.metadata["motorPorts"], ["A"])
        self.assertEqual(compiled.metadata["motorPorts"], official.metadata["motorPorts"])
        self.assertEqual(compiled.control_program[40], 16)

    def test_python_compiler_matches_official_wait_fixture(self):
        fixture_dir = (
            Path(__file__).resolve().parents[1]
            / "fixtures"
            / "compiler"
        )
        workspace_xml = (fixture_dir / "wait-1.xml").read_text(encoding="utf-8")
        official = library.CompiledProgram.from_manifest(
            json.loads(
                (fixture_dir / "wait-1.official.json").read_text(encoding="utf-8")
            )
        )
        compiled = library.CompiledProgram.from_manifest(
            library.compile_workspace(
                workspace_xml,
                "Wait 1 Fixture",
                compiled_at=datetime(2026, 11, 2, 21, 19, 22),
            )
        )

        self.assertEqual(compiled.control_program, official.control_program)
        self.assertEqual(
            compiled.control_program_length, official.control_program_length
        )
        self.assertEqual(compiled.image_area, official.image_area)
        self.assertEqual(compiled.image_length, official.image_length)
        self.assertEqual(compiled.metadata["motorPorts"], official.metadata["motorPorts"])
        self.assertEqual(
            compiled.metadata["supportedBlocks"],
            [
                "knex_motor_run",
                "knex_motor_rotations",
                "knex_motor_pair",
                "knex_wait",
                "knex_repeat",
                "knex_stop_motors",
                "knex_output_value",
                "knex_sensor_led",
                "knex_sensor_gain",
                "knex_display_text",
                "knex_display_clear",
                "knex_display_image",
                "knex_while",
                "knex_procedure_call",
                "knex_procedure_def",
            ],
        )
        self.assertNotEqual(compiled.compiler, "official")

    def test_python_compiler_matches_official_display_fixtures(self):
        fixtures = [
            "display-clear-wait-1",
            "display-text-line-0-hello",
            "display-multiline-text",
            "if-distance-display-branches",
        ]
        fixture_dir = Path(__file__).resolve().parents[1] / "fixtures" / "compiler"
        for name in fixtures:
            xml = (fixture_dir / f"{name}.xml").read_text(encoding="utf-8")
            official_data = json.loads((fixture_dir / f"{name}.official.json").read_text(encoding="utf-8"))
            official = library.CompiledProgram.from_manifest(official_data)
            compiled_dict = library.compile_workspace(xml, name, compiled_at=datetime(2026, 11, 4, 12, 0, 0))
            compiled = library.CompiledProgram.from_manifest(compiled_dict)
            with self.subTest(fixture=name):
                self.assertEqual(
                    compiled.control_program_length,
                    official.control_program_length,
                    f"{name}: control program length mismatch",
                )
                official_pcode = official.control_program[136:official.control_program_length]
                compiled_pcode = compiled.control_program[136:compiled.control_program_length]
                self.assertEqual(
                    compiled_pcode,
                    official_pcode,
                    f"{name}: compiled bytecode does not match official compiler",
                )

    def test_python_compiler_rejects_invalid_display_blocks(self):
        invalid_line_xml = (
            '<xml xmlns="https://developers.google.com/blockly/xml">'
            '<block type="knex_start"><statement name="DO">'
            '<block type="knex_display_text">'
            '<field name="LINE">4</field>'
            '<field name="TEXT">Hello</field>'
            '</block></statement></block></xml>'
        )
        with self.assertRaisesRegex(ValueError, "LCD line must be 0, 1, 2, or 3"):
            library.compile_workspace(invalid_line_xml, "Invalid Line")

        too_long_xml = (
            '<xml xmlns="https://developers.google.com/blockly/xml">'
            '<block type="knex_start"><statement name="DO">'
            '<block type="knex_display_text">'
            '<field name="LINE">0</field>'
            f'<field name="TEXT">{"a" * 121}</field>'
            '</block></statement></block></xml>'
        )
        with self.assertRaisesRegex(ValueError, "LCD text must be 120 characters or fewer"):
            library.compile_workspace(too_long_xml, "Too Long Text")

        ctrl_char_xml = (
            '<xml xmlns="https://developers.google.com/blockly/xml">'
            '<block type="knex_start"><statement name="DO">'
            '<block type="knex_display_text">'
            '<field name="LINE">0</field>'
            '<field name="TEXT">Hello\tWorld</field>'
            '</block></statement></block></xml>'
        )
        with self.assertRaisesRegex(ValueError, "cannot contain control characters"):
            library.compile_workspace(ctrl_char_xml, "Control Char")

    def test_python_compiler_matches_official_while_fixtures(self):
        fixtures = [
            "while-distance-wait",
            "while-variable-count-wait",
            "while-motor-run-wait",
            "while-button-wait",
        ]
        fixture_dir = Path(__file__).resolve().parents[1] / "fixtures" / "compiler"
        for name in fixtures:
            xml = (fixture_dir / f"{name}.xml").read_text(encoding="utf-8")
            official_data = json.loads((fixture_dir / f"{name}.official.json").read_text(encoding="utf-8"))
            official = library.CompiledProgram.from_manifest(official_data)
            raw_off = library.packages.base64.b64decode(official_data["controlProgram"])
            ts_bytes = raw_off[65:71]
            ts = datetime(2000 + ts_bytes[0], ts_bytes[1], ts_bytes[2], ts_bytes[3], ts_bytes[4], ts_bytes[5])
            compiled_dict = library.compile_workspace(xml, name, compiled_at=ts)
            compiled = library.CompiledProgram.from_manifest(compiled_dict)
            with self.subTest(fixture=name):
                self.assertEqual(
                    compiled.control_program_length,
                    official.control_program_length,
                    f"{name}: control program length mismatch",
                )
                self.assertEqual(
                    compiled.control_program,
                    official.control_program,
                    f"{name}: control program mismatch",
                )
                self.assertEqual(compiled.metadata["motorPorts"], official.metadata["motorPorts"])
                self.assertEqual(compiled.metadata["sensorPorts"], official.metadata["sensorPorts"])
                self.assertEqual(compiled.metadata["sensorRequirements"], official.metadata["sensorRequirements"])

    def test_python_compiler_rejects_invalid_while_blocks(self):
        invalid_iter_xml = (
            '<xml xmlns="https://developers.google.com/blockly/xml">'
            '<block type="knex_start"><statement name="DO">'
            '<block type="knex_while">'
            '<field name="CONDITION">1 &lt; 2</field>'
            '<field name="MAX_ITERATIONS">101</field>'
            '<statement name="DO"><block type="knex_wait"><field name="SECONDS">1</field></block></statement>'
            '</block></statement></block></xml>'
        )
        with self.assertRaisesRegex(ValueError, "While max iterations must be an integer from 1 to 100"):
            library.compile_workspace(invalid_iter_xml, "Invalid Iterations")

        empty_body_xml = (
            '<xml xmlns="https://developers.google.com/blockly/xml">'
            '<block type="knex_start"><statement name="DO">'
            '<block type="knex_while">'
            '<field name="CONDITION">1 &lt; 2</field>'
            '<field name="MAX_ITERATIONS">5</field>'
            '</block></statement></block></xml>'
        )
        with self.assertRaisesRegex(ValueError, "Bounded while blocks need at least one command in the loop body"):
            library.compile_workspace(empty_body_xml, "Empty Body")

        invalid_btn_xml = (
            '<xml xmlns="https://developers.google.com/blockly/xml">'
            '<block type="knex_start"><statement name="DO">'
            '<block type="knex_while">'
            '<field name="CONDITION">button(1) &gt; 0</field>'
            '<field name="MAX_ITERATIONS">5</field>'
            '<statement name="DO"><block type="knex_wait"><field name="SECONDS">1</field></block></statement>'
            '</block></statement></block></xml>'
        )
        with self.assertRaisesRegex(ValueError, "Button conditions support only == and != comparisons"):
            library.compile_workspace(invalid_btn_xml, "Invalid Button Condition")

    def test_python_compiler_matches_official_sensor_config_fixtures(self):
        fixtures = [
            ("sensor-config-led-on-gain-0-port-1", [1]),
            ("sensor-config-led-off-gain-2-port-3", [3]),
            ("sensor-config-multiport", [2, 4]),
            ("sensor-config-conditional-distance", [1, 2]),
        ]
        fixture_dir = Path(__file__).resolve().parents[1] / "fixtures" / "compiler"
        for name, expected_sensor_ports in fixtures:
            xml = (fixture_dir / f"{name}.xml").read_text(encoding="utf-8")
            official_data = json.loads((fixture_dir / f"{name}.official.json").read_text(encoding="utf-8"))
            official = library.CompiledProgram.from_manifest(official_data)
            compiled_dict = library.compile_workspace(xml, name, compiled_at=datetime(2026, 11, 4, 12, 0, 0))
            compiled = library.CompiledProgram.from_manifest(compiled_dict)
            with self.subTest(fixture=name):
                self.assertEqual(
                    compiled.control_program_length,
                    official.control_program_length,
                    f"{name}: control program length mismatch",
                )
                official_pcode = official.control_program[136:official.control_program_length]
                compiled_pcode = compiled.control_program[136:compiled.control_program_length]
                self.assertEqual(
                    compiled_pcode,
                    official_pcode,
                    f"{name}: pcode mismatch",
                )
                self.assertEqual(
                    compiled.control_program[:65],
                    official.control_program[:65],
                    f"{name}: header bytes 0..65 mismatch",
                )
                self.assertEqual(
                    compiled.metadata["sensorPorts"],
                    expected_sensor_ports,
                )
                self.assertEqual(
                    compiled.metadata["sensorPorts"],
                    official.metadata["sensorPorts"],
                )
                self.assertEqual(
                    compiled.metadata["sensorRequirements"],
                    official.metadata["sensorRequirements"],
                )
                self.assertIn("knex_sensor_led", compiled.metadata["supportedBlocks"])
                self.assertIn("knex_sensor_gain", compiled.metadata["supportedBlocks"])

    def test_python_compiler_rejects_invalid_sensor_config(self):
        def xml_led(port, state):
            return (
                '<xml xmlns="https://developers.google.com/blockly/xml">'
                '<block type="knex_start"><statement name="DO">'
                f'<block type="knex_sensor_led"><field name="PORT">{port}</field>'
                f'<field name="STATE">{state}</field><next>'
                '<block type="knex_wait"><field name="SECONDS">1</field></block>'
                '</next></block></statement></block></xml>'
            )
        def xml_gain(port, gain):
            return (
                '<xml xmlns="https://developers.google.com/blockly/xml">'
                '<block type="knex_start"><statement name="DO">'
                f'<block type="knex_sensor_gain"><field name="PORT">{port}</field>'
                f'<field name="GAIN">{gain}</field><next>'
                '<block type="knex_wait"><field name="SECONDS">1</field></block>'
                '</next></block></statement></block></xml>'
            )
        with self.assertRaisesRegex(ValueError, "Sensor port"):
            library.compile_workspace(xml_led(0, "ON"), "T")
        with self.assertRaisesRegex(ValueError, "Sensor port"):
            library.compile_workspace(xml_led(7, "ON"), "T")
        with self.assertRaisesRegex(ValueError, "Sensor LED state"):
            library.compile_workspace(xml_led(1, "MAYBE"), "T")
        with self.assertRaisesRegex(ValueError, "Sensor port"):
            library.compile_workspace(xml_gain(0, 1), "T")
        with self.assertRaisesRegex(ValueError, "Sensor gain"):
            library.compile_workspace(xml_gain(1, 3), "T")
        with self.assertRaisesRegex(ValueError, "Sensor gain"):
            library.compile_workspace(xml_gain(1, -1), "T")

    def test_python_compiler_rejects_unported_constructs_and_unsafe_xml(self):
        with self.assertRaisesRegex(ValueError, "not supported"):
            library.compile_workspace(
                '<xml><block type="knex_start"><statement name="DO">'
                '<block type="knex_sound"/></statement></block></xml>',
                "Not ported",
            )
        with self.assertRaisesRegex(ValueError, "DTD or entity"):
            library.compile_workspace(
                '<!DOCTYPE xml [<!ENTITY x "x">]><xml>&x;</xml>', "Unsafe"
            )
        with self.assertRaisesRegex(ValueError, "numeric literals and arithmetic"):
            library.compile_workspace(
                '<xml><block type="knex_start"><statement name="DO">'
                '<block type="knex_wait"><field name="SECONDS">duration</field>'
                '</block></statement></block></xml>',
                "Expression not ported",
            )
        with self.assertRaisesRegex(ValueError, "invalid syntax"):
            library.compile_workspace(
                '<xml><block type="knex_start"><statement name="DO">'
                '<block type="knex_wait">'
                '<field name="SECONDS">1 + 2 + 3</field>'
                '</block></statement></block></xml>',
                "Unsupported expression chain",
            )
        with self.assertRaisesRegex(ValueError, "Motor speed must be from 1 to 100"):
            library.compile_workspace(
                '<xml><block type="knex_start"><statement name="DO">'
                '<block type="knex_motor_run">'
                '<field name="MOTOR">A</field><field name="SPEED">101</field>'
                '</block></statement></block></xml>',
                "Invalid motor speed",
            )
        for speed in ("0", "101"):
            with self.subTest(speed=speed):
                with self.assertRaisesRegex(
                    ValueError, "Motor speed must be from 1 to 100"
                ):
                    library.compile_workspace(
                        '<xml><block type="knex_start"><statement name="DO">'
                        '<block type="knex_motor_run">'
                        f'<field name="MOTOR">A</field><field name="SPEED">{speed}</field>'
                        '</block></statement></block></xml>',
                        "Invalid motor speed",
                    )
        for rotations in ("0", "1001"):
            with self.subTest(rotations=rotations):
                with self.assertRaisesRegex(
                    ValueError, "Motor rotations must be from 0.1 to 1000"
                ):
                    library.compile_workspace(
                        '<xml><block type="knex_start"><statement name="DO">'
                        '<block type="knex_motor_rotations">'
                        f'<field name="ROTATIONS">{rotations}</field>'
                        '</block></statement></block></xml>',
                        "Invalid motor rotations",
                    )
        with self.assertRaisesRegex(ValueError, "Motor direction"):
            library.compile_workspace(
                '<xml><block type="knex_start"><statement name="DO">'
                '<block type="knex_motor_run">'
                '<field name="DIRECTION">sideways</field>'
                '</block></statement></block></xml>',
                "Invalid motor direction",
            )
        with self.assertRaisesRegex(ValueError, "Motor port"):
            library.compile_workspace(
                '<xml><block type="knex_start"><statement name="DO">'
                '<block type="knex_motor_run">'
                '<field name="MOTOR">E</field>'
                '</block></statement></block></xml>',
                "Invalid motor port",
            )
        pair_xml = (
            Path(__file__).resolve().parents[1]
            / "fixtures"
            / "compiler"
            / "motor-pair-a-forward-d-reverse-rotations.xml"
        ).read_text(encoding="utf-8")
        invalid_pairs = (
            (
                pair_xml.replace(
                    '<field name="MOTOR2">D</field>',
                    '<field name="MOTOR2">A</field>',
                ),
                "two different motor ports",
            ),
            (
                pair_xml.replace(
                    '<field name="MOTOR2">D</field>',
                    '<field name="MOTOR2">E</field>',
                ),
                "Motor ports must be A, B, C, or D",
            ),
            (
                pair_xml.replace(
                    '<field name="DIRECTION2">rev</field>',
                    '<field name="DIRECTION2">sideways</field>',
                ),
                "Motor directions must be forward or reverse",
            ),
            (
                pair_xml.replace(
                    '<field name="SPEED1">80</field>',
                    '<field name="SPEED1">101</field>',
                ),
                "Motor 1 speed must be from 1 to 100",
            ),
            (
                pair_xml.replace(
                    '<field name="SPEED2">70</field>',
                    '<field name="SPEED2">0</field>',
                ),
                "Motor 2 speed must be from 1 to 100",
            ),
            (
                pair_xml.replace(
                    '<field name="ROTATIONS">1.5</field>',
                    '<field name="ROTATIONS">1001</field>',
                ),
                "Motor rotations must be from 0.1 to 1000",
            ),
            (
                pair_xml.replace(
                    '<field name="ACTION">rotations</field>',
                    '<field name="ACTION">time</field>',
                ),
                "Coordinated motor action must be indefinite or rotations",
            ),
        )
        for xml, message in invalid_pairs:
            with self.subTest(message=message):
                with self.assertRaisesRegex(ValueError, message):
                    library.compile_workspace(xml, "Invalid motor pair")
        repeat_template = (
            '<xml><block type="knex_start"><statement name="DO">'
            '<block type="knex_repeat"><field name="TIMES">{times}</field>'
            '<statement name="DO"><block type="knex_wait">'
            '<field name="SECONDS">1</field></block></statement></block>'
            '</statement></block></xml>'
        )
        for repeat_count in ("0", "101", "two"):
            with self.subTest(repeat_count=repeat_count):
                with self.assertRaisesRegex(
                    ValueError, "Repeat count must be an integer from 1 to 100"
                ):
                    library.compile_workspace(
                        repeat_template.format(times=repeat_count),
                        "Invalid repeat count",
                    )
        oversized_repeat = repeat_template.format(times="100").replace(
            '<field name="SECONDS">1</field>',
            '<field name="SECONDS">1</field><next>'
            '<block type="knex_wait"><field name="SECONDS">2</field><next>'
            '<block type="knex_wait"><field name="SECONDS">3</field></block>'
            '</next></block>'
            '</next>',
        )
        with self.assertRaisesRegex(
            ValueError, "expanded program is limited to 250 blocks"
        ):
            library.compile_workspace(oversized_repeat, "Too many expanded blocks")
        nested_body = (
            '<block type="knex_wait"><field name="SECONDS">1</field></block>'
        )
        for _ in range(9):
            nested_body = (
                '<block type="knex_repeat"><field name="TIMES">1</field>'
                f'<statement name="DO">{nested_body}</statement></block>'
            )
        nested_over_limit = (
            '<xml><block type="knex_start"><statement name="DO">'
            f'{nested_body}</statement></block></xml>'
        )
        with self.assertRaisesRegex(ValueError, "Nested control blocks"):
            library.compile_workspace(nested_over_limit, "Repeat nesting limit")
        branch_xml = (
            Path(__file__).resolve().parents[1]
            / "fixtures"
            / "compiler"
            / "if-numeric-both-branches-with-continuation.xml"
        ).read_text(encoding="utf-8")
        with self.assertRaisesRegex(ValueError, "Numeric condition operator"):
            library.compile_workspace(
                branch_xml.replace(
                    '<field name="OPERATOR">&lt;</field>',
                    '<field name="OPERATOR">contains</field>',
                ),
                "Invalid condition operator",
            )
        with self.assertRaisesRegex(ValueError, "numeric literals and arithmetic"):
            library.compile_workspace(
                branch_xml.replace(
                    "<field name=\"LEFT\">1</field>",
                    "<field name=\"LEFT\">count</field>",
                ),
                "Unported variable condition",
            )
        variable_xml = (
            Path(__file__).resolve().parents[1]
            / "fixtures"
            / "compiler"
            / "if-variable-assignment-then-wait-else-wait.xml"
        ).read_text(encoding="utf-8")
        with self.assertRaisesRegex(ValueError, "numeric literals and arithmetic"):
            library.compile_workspace(
                variable_xml.replace(
                    '<field name="VALUE">3</field>',
                    '<field name="VALUE">missing + 1</field>',
                ),
                "Unassigned variable reference",
            )
        distance_xml = (
            Path(__file__).resolve().parents[1]
            / "fixtures"
            / "compiler"
            / "if-distance-waits-port-1.xml"
        ).read_text(encoding="utf-8")
        for port in ("0", "7", "bad"):
            with self.subTest(sensor_port=port):
                with self.assertRaisesRegex(ValueError, "Distance sensor port"):
                    library.compile_workspace(
                        distance_xml.replace(
                            '<field name="PORT">1</field>',
                            f'<field name="PORT">{port}</field>',
                        ),
                        "Invalid distance sensor port",
                    )
        variable_threshold_xml = (
            Path(__file__).resolve().parents[1]
            / "fixtures"
            / "compiler"
            / "if-distance-variable-threshold-port-2.xml"
        ).read_text(encoding="utf-8")
        with self.assertRaisesRegex(ValueError, "numeric literals and arithmetic"):
            library.compile_workspace(
                variable_threshold_xml.replace(
                    '<field name="VALUE">100 + 20</field>',
                    '<field name="VALUE">missing + 20</field>',
                ),
                "Unassigned distance threshold variable",
            )
        with self.assertRaisesRegex(ValueError, "from 0 to 2500"):
            library.compile_workspace(
                distance_xml.replace(
                    '<field name="THRESHOLD">100</field>',
                    '<field name="THRESHOLD">2501</field>',
                ),
                "Out of range distance threshold",
            )
        with self.assertRaisesRegex(ValueError, "require a terminal stop-all"):
            library.compile_workspace(
                distance_xml.replace(
                    '<block type="knex_wait">\n'
                    '            <field name="SECONDS">1</field>\n'
                    '          </block>',
                    '<block type="knex_motor_run">'
                    '<field name="MOTOR">A</field></block>',
                ),
                "Distance motor branch without stop-all",
            )
        rotation_branch_xml = (
            Path(__file__).resolve().parents[1]
            / "fixtures"
            / "compiler"
            / "if-distance-rotation-then-wait-stop-all.xml"
        ).read_text(encoding="utf-8")
        with self.assertRaisesRegex(ValueError, "require a terminal stop-all"):
            library.compile_workspace(
                rotation_branch_xml.replace(
                    '<next>\n'
                    '          <block type="knex_stop_motors">'
                    '<field name="MOTOR">all</field></block>\n'
                    '        </next>',
                    "",
                ),
                "Rotation branch without stop-all",
            )
        output_xml = (
            Path(__file__).resolve().parents[1]
            / "fixtures"
            / "compiler"
            / "output-value-ch0-red-wait.xml"
        ).read_text(encoding="utf-8")
        for bad_channel in ("2", "-1", "two"):
            with self.subTest(bad_channel=bad_channel):
                with self.assertRaisesRegex(ValueError, "Output channel must be 0 or 1"):
                    library.compile_workspace(
                        output_xml.replace(
                            '<field name="OUTPUT">0</field>',
                            f'<field name="OUTPUT">{bad_channel}</field>',
                        ),
                        "Invalid output channel",
                    )
        with self.assertRaisesRegex(ValueError, "Output value must be off, red, green, yellow, or notset"):
            library.compile_workspace(
                output_xml.replace(
                    '<field name="VALUE">red</field>',
                    '<field name="VALUE">blue</field>',
                ),
                "Invalid output value",
            )
        button_xml = (
            Path(__file__).resolve().parents[1]
            / "fixtures"
            / "compiler"
            / "if-button-pressed-port-1.xml"
        ).read_text(encoding="utf-8")
        for bad_port in ("0", "7"):
            with self.subTest(bad_button_port=bad_port):
                with self.assertRaisesRegex(ValueError, "Button sensor port must be from 1 to 6"):
                    library.compile_workspace(
                        button_xml.replace(
                            '<field name="CONDITION">button(1) == 1</field>',
                            f'<field name="CONDITION">button({bad_port}) == 1</field>',
                        ),
                        "Invalid button port",
                    )
        with self.assertRaisesRegex(ValueError, "Button conditions support only == and !="):
            library.compile_workspace(
                button_xml.replace(
                    '<field name="CONDITION">button(1) == 1</field>',
                    '<field name="CONDITION">button(1) &gt; 0</field>',
                ),
                "Invalid button operator",
            )
        with self.assertRaisesRegex(ValueError, "Button conditions must compare against 0 or 1"):
            library.compile_workspace(
                button_xml.replace(
                    '<field name="CONDITION">button(1) == 1</field>',
                    '<field name="CONDITION">button(1) == 2</field>',
                ),
                "Invalid button value",
            )
        with self.assertRaisesRegex(ValueError, "Boolean conditions must compare button"):
            library.compile_workspace(
                button_xml.replace(
                    '<field name="CONDITION">button(1) == 1</field>',
                    '<field name="CONDITION">speed &gt; 20 and distance(1) &lt; 100</field>',
                ),
                "Unported boolean condition",
            )
        pair_branch_xml = (
            Path(__file__).resolve().parents[1]
            / "fixtures"
            / "compiler"
            / "if-distance-motor-pair-rotations-then-stop-all.xml"
        ).read_text(encoding="utf-8")
        with self.assertRaisesRegex(ValueError, "two different motor ports"):
            library.compile_workspace(
                pair_branch_xml.replace(
                    '<field name="MOTOR2">D</field>',
                    '<field name="MOTOR2">A</field>',
                ),
                "Duplicate pair branch port",
            )
        with self.assertRaisesRegex(ValueError, "require a terminal stop-all"):
            library.compile_workspace(
                branch_xml.replace(
                    '<block type="knex_wait">\n'
                    '            <field name="SECONDS">1</field>\n'
                    '          </block>',
                    '<block type="knex_motor_run">'
                    '<field name="MOTOR">A</field></block>',
                ),
                "Unsupported branch action",
            )
        with self.assertRaisesRegex(ValueError, "require a terminal stop-all"):
            library.compile_workspace(
                branch_xml.replace(
                    '<field name="SECONDS">2</field>',
                    '<field name="SECONDS">2</field><next>'
                    '<block type="knex_motor_run">'
                    '<field name="MOTOR">A</field></block></next>',
                ),
                "Unsupported branch continuation",
            )

    def test_official_wait_fixture_metadata_and_stable_executable_bytes(self):
        fixture_path = (
            Path(__file__).resolve().parents[1]
            / "fixtures"
            / "compiler"
            / "wait-1.official.json"
        )
        manifest = json.loads(fixture_path.read_text(encoding="utf-8"))
        package = library.CompiledProgram.from_manifest(manifest)

        self.assertEqual(package.compiler, "official")
        self.assertEqual(package.name, "Wait 1 Fixture")
        self.assertEqual(package.control_program_length, 195)
        self.assertEqual(package.image_length, 0)
        self.assertEqual(package.metadata["motorPorts"], [])
        self.assertEqual(package.control_program[71], len(package.name))
        self.assertEqual(
            package.control_program[72:72 + len(package.name) * 2],
            package.name.encode("utf-16-be"),
        )
        self.assertTrue(all(0 <= value <= limit for value, limit in zip(
            package.control_program[65:71], (99, 12, 31, 23, 59, 59)
        )))
        executable = package.control_program[136:package.control_program_length]
        self.assertEqual(
            hashlib.sha256(executable).hexdigest(),
            "cc9109cc93d687bb9a582e56958d6f48415a0a51a73dbae97ce960e56bab3d1b",
        )

    def test_compiled_package_round_trips_browser_manifest(self):
        package = library.CompiledProgram.from_manifest(make_manifest())
        self.assertEqual(package.name, "Test package")
        self.assertEqual(package.compiler, "official")
        self.assertEqual(package.metadata["motorPorts"], ["A"])
        restored = library.CompiledProgram.from_manifest(package.to_manifest())
        self.assertEqual(restored, package)

    def test_package_rejects_bad_base64_lengths_and_sound_checksum(self):
        manifest = make_manifest()
        manifest["controlProgram"] = "not base64"
        with self.assertRaisesRegex(ValueError, "invalid base64"):
            library.CompiledProgram.from_manifest(manifest)

        manifest = make_manifest()
        manifest["controlProgram"] = base64.b64encode(b"\x00").decode("ascii")
        with self.assertRaisesRegex(ValueError, "exactly 32768"):
            library.CompiledProgram.from_manifest(manifest)

        sound_area, checksum = create_sound_area()
        manifest = make_manifest()
        manifest.update(
            soundArea=base64.b64encode(sound_area).decode("ascii"),
            soundLength=43,
            soundChecksum=checksum ^ 1,
        )
        with self.assertRaisesRegex(ValueError, "checksum"):
            library.CompiledProgram.from_manifest(manifest)

    def test_package_validates_sound_area_and_preserves_manifest_metadata(self):
        sound_area, checksum = create_sound_area()
        manifest = make_manifest()
        manifest.update(
            soundArea=base64.b64encode(sound_area).decode("ascii"),
            soundLength=43,
            soundChecksum=checksum,
        )
        package = library.CompiledProgram.from_manifest(manifest)
        self.assertEqual(package.to_manifest()["soundChecksum"], checksum)
        self.assertEqual(package.metadata["motorPorts"], ["A"])

    def test_build_and_parse_sound_area_official_parity(self):
        sounds = [bytes([0xA1, 0xB2]), bytes([0xC3])]
        area, usable_length, checksum = library.build_sound_area(sounds)
        self.assertEqual(len(area), 131072)
        self.assertEqual(usable_length, 49)
        self.assertEqual(checksum, 0x1D8A)

        entries = library.parse_sound_area(area, usable_length, checksum)
        self.assertEqual(len(entries), 2)
        self.assertEqual(entries[0].index, 0)
        self.assertEqual(entries[0].start_offset, 46)
        self.assertEqual(entries[0].end_offset, 47)
        self.assertEqual(entries[0].length, 2)
        self.assertEqual(entries[0].payload, b"\xA1\xB2")

        self.assertEqual(entries[1].index, 1)
        self.assertEqual(entries[1].start_offset, 48)
        self.assertEqual(entries[1].end_offset, 48)
        self.assertEqual(entries[1].length, 1)
        self.assertEqual(entries[1].payload, b"\xC3")

        package = library.CompiledProgram.from_manifest(make_manifest())
        self.assertEqual(package.sounds, ())
        self.assertEqual(package.extract_sounds(), [])

        with_sounds_pkg = package.with_sounds(sounds)
        self.assertEqual(len(with_sounds_pkg.sounds), 2)
        self.assertEqual(with_sounds_pkg.extract_sounds(), sounds)
        manifest = with_sounds_pkg.to_manifest()
        self.assertEqual(manifest["soundLength"], 49)
        self.assertEqual(manifest["soundChecksum"], 0x1D8A)

        reloaded = library.CompiledProgram.from_manifest(manifest)
        self.assertEqual(reloaded.extract_sounds(), sounds)

        box = library.KnexBox("Sound Box")
        box.wait(1.0)
        box.set_sounds(sounds)
        box_compiled = box.compile()
        self.assertEqual(box_compiled.extract_sounds(), sounds)

        with self.assertRaisesRegex(ValueError, "At least one compressed sound"):
            library.build_sound_area([])
        with self.assertRaisesRegex(ValueError, "non-empty"):
            library.build_sound_area([b""])
        with self.assertRaisesRegex(ValueError, "non-empty"):
            library.build_sound_area(["not-bytes"])

    def test_export_and_import_sound_bundle(self):
        sounds = [bytes([0x11, 0x22]), bytes([0x33, 0x44, 0x55])]
        with tempfile.TemporaryDirectory() as tmp_dir:
            bundle_file = Path(tmp_dir) / "assets.knexsound"

            path = library.export_sound_bundle(sounds, bundle_file, metadata={"theme": "space"})
            self.assertEqual(path, bundle_file)
            self.assertTrue(bundle_file.exists())

            loaded_sounds, manifest = library.import_sound_bundle(bundle_file)
            self.assertEqual(loaded_sounds, sounds)
            self.assertEqual(manifest["soundCount"], 2)
            self.assertEqual(manifest["metadata"]["theme"], "space")
            self.assertEqual(len(manifest["assets"]), 2)

            package = library.CompiledProgram.from_manifest(make_manifest()).with_sounds(sounds)
            pkg_bundle = Path(tmp_dir) / "program_sounds.zip"
            package.export_sound_bundle(pkg_bundle)
            self.assertTrue(pkg_bundle.exists())

            empty_pkg = library.CompiledProgram.from_manifest(make_manifest())
            reloaded_pkg = empty_pkg.with_sound_bundle(pkg_bundle)
            self.assertEqual(reloaded_pkg.extract_sounds(), sounds)

            box = library.KnexBox("Audio Rover")
            box.wait(0.5)
            box.load_sound_bundle(bundle_file)
            self.assertEqual(box._sounds, sounds)
            box_compiled = box.compile()
            self.assertEqual(box_compiled.extract_sounds(), sounds)

            box_bundle = Path(tmp_dir) / "box_sounds.knexsound"
            box.export_sound_bundle(box_bundle)
            self.assertTrue(box_bundle.exists())

            with self.assertRaisesRegex(ValueError, "empty sound bundle"):
                library.export_sound_bundle([], Path(tmp_dir) / "empty.knexsound")
            with self.assertRaisesRegex(FileNotFoundError, "not found"):
                library.import_sound_bundle(Path(tmp_dir) / "nonexistent.knexsound")

    def test_uploader_stores_and_verifies_without_starting_program(self):
        transport = MockHidTransport()
        package = library.CompiledProgram.from_manifest(make_manifest())
        result = library.ProgramUploader(transport).upload_to_slot(3, package)

        self.assertEqual(result, library.UploadResult(3, "Test package", True))
        self.assertEqual(transport.sent[0][:3], b"\x49\x42\x00")
        self.assertEqual(transport.sent[-1][:3], b"\x49\x42\x01")
        self.assertTrue(any(report[:3] == b"\x4d\x43\x03" for report in transport.sent))
        self.assertTrue(any(report[:3] == b"\x4d\x41\x03" for report in transport.sent))
        self.assertFalse(any(report[:2] == b"\x43\x41" for report in transport.sent))

    def test_uploader_rejects_invalid_slot_and_unverified_slot(self):
        package = library.CompiledProgram.from_manifest(make_manifest())
        with self.assertRaisesRegex(ValueError, "slot"):
            library.ProgramUploader(MockHidTransport()).upload_to_slot(10, package)

        transport = MockHidTransport()
        transport._ack = lambda slot_present=False: bytes((0xFF, 0x4F, 0)) + bytes(61)
        with self.assertRaisesRegex(OSError, "did not confirm"):
            library.ProgramUploader(transport).upload_to_slot(0, package)
        self.assertEqual(transport.sent[-1][:3], b"\x49\x42\x01")

    def test_create_and_update_program_records_without_mutating_input(self):
        block_program = library.create_blocks_program(
            "Blocks", '<xml><block type="knex_start"/></xml>', "now"
        )
        text_program = library.create_text_program("Draft", "wait 1", "now")
        original = [block_program, text_program]
        edited = library.update_program(
            original,
            "Draft",
            new_name="Renamed",
            source_text="wait 2",
            updated_at="later",
        )
        self.assertEqual(original[1]["name"], "Draft")
        self.assertEqual(edited[1]["name"], "Renamed")
        self.assertEqual(edited[1]["sourceText"], "wait 2")
        self.assertEqual(edited[1]["updatedAt"], "later")
        with self.assertRaisesRegex(ValueError, "already exists"):
            library.update_program(original, "Draft", new_name="Blocks")

    def test_save_and_load_backup_file(self):
        programs = [library.create_text_program("Draft", "wait 1", "now")]
        with tempfile.TemporaryDirectory() as temp_dir:
            path = Path(temp_dir) / "nested" / "library.json"
            library.save_backup(path, programs, "exported")
            loaded = library.load_backup(path)
            self.assertEqual(loaded, programs)
            self.assertEqual(json.loads(path.read_text(encoding="utf-8"))["version"], 1)


    def test_python_compiler_matches_official_procedure_fixtures(self):
        fixture_dir = Path(__file__).resolve().parents[1] / "fixtures" / "compiler"
        fixtures = [
            "procedure-call-wait",
            "procedure-call-times-3",
            "procedure-multi-call",
            "procedure-motor-run",
        ]
        for name in fixtures:
            with self.subTest(name=name):
                workspace_xml = (fixture_dir / f"{name}.xml").read_text(encoding="utf-8")
                manifest_data = json.loads(
                    (fixture_dir / f"{name}.official.json").read_text(encoding="utf-8")
                )
                official = library.CompiledProgram.from_manifest(manifest_data)
                dt = datetime(
                    2000 + official.control_program[65],
                    official.control_program[66],
                    official.control_program[67],
                    official.control_program[68],
                    official.control_program[69],
                    official.control_program[70],
                )
                compiled = library.CompiledProgram.from_manifest(
                    library.compile_workspace(workspace_xml, name, compiled_at=dt)
                )
                self.assertEqual(compiled.control_program_length, official.control_program_length)
                self.assertEqual(
                    compiled.control_program[136 : compiled.control_program_length],
                    official.control_program[136 : official.control_program_length],
                )
                self.assertEqual(
                    compiled.control_program[:65],
                    official.control_program[:65],
                )
                self.assertEqual(
                    compiled.control_program[71:136],
                    official.control_program[71:136],
                )
                self.assertEqual(compiled.metadata["motorPorts"], official.metadata["motorPorts"])

    def test_python_compiler_rejects_invalid_procedure_blocks(self):
        with self.assertRaisesRegex(ValueError, "Procedure names must start"):
            library.compile_workspace(
                '<xml><block type="knex_start"><statement name="DO"><block type="knex_wait"><field name="SECONDS">1</field></block></statement></block><block type="knex_procedure_def"><field name="NAME">123bad</field><statement name="DO"><block type="knex_wait"><field name="SECONDS">1</field></block></statement></block></xml>',
                "Invalid Name",
            )
        with self.assertRaisesRegex(ValueError, "defined more than once"):
            library.compile_workspace(
                '<xml><block type="knex_start"><statement name="DO"><block type="knex_wait"><field name="SECONDS">1</field></block></statement></block><block type="knex_procedure_def"><field name="NAME">foo</field><statement name="DO"><block type="knex_wait"><field name="SECONDS">1</field></block></statement></block><block type="knex_procedure_def"><field name="NAME">foo</field><statement name="DO"><block type="knex_wait"><field name="SECONDS">1</field></block></statement></block></xml>',
                "Duplicate",
            )
        with self.assertRaisesRegex(ValueError, "needs at least one command"):
            library.compile_workspace(
                '<xml><block type="knex_start"><statement name="DO"><block type="knex_wait"><field name="SECONDS">1</field></block></statement></block><block type="knex_procedure_def"><field name="NAME">empty</field></block></xml>',
                "Empty Proc",
            )
        with self.assertRaisesRegex(ValueError, "is not defined"):
            library.compile_workspace(
                '<xml><block type="knex_start"><statement name="DO"><block type="knex_procedure_call"><field name="NAME">missing</field></block></statement></block></xml>',
                "Undefined Call",
            )
        with self.assertRaisesRegex(ValueError, "Recursive procedure calls"):
            library.compile_workspace(
                '<xml><block type="knex_start"><statement name="DO"><block type="knex_procedure_call"><field name="NAME">rec</field></block></statement></block><block type="knex_procedure_def"><field name="NAME">rec</field><statement name="DO"><block type="knex_procedure_call"><field name="NAME">rec</field></block></statement></block></xml>',
                "Recursive",
            )
        with self.assertRaisesRegex(ValueError, "Procedure call count"):
            library.compile_workspace(
                '<xml><block type="knex_start"><statement name="DO"><block type="knex_procedure_call"><field name="NAME">proc</field><field name="TIMES">0</field></block></statement></block><block type="knex_procedure_def"><field name="NAME">proc</field><statement name="DO"><block type="knex_wait"><field name="SECONDS">1</field></block></statement></block></xml>',
                "Bad Count",
            )

    def test_single_motor_stop_and_multi_stop_linear_sequence(self):
        workspace_xml = """<xml xmlns="https://developers.google.com/blockly/xml">
          <block type="knex_start">
            <statement name="DO">
              <block type="knex_motor_run">
                <field name="MOTOR">A</field>
                <field name="DIRECTION">fwd</field>
                <field name="SPEED">100</field>
                <next>
                  <block type="knex_output_value">
                    <field name="OUTPUT">0</field>
                    <field name="VALUE">yellow</field>
                    <next>
                      <block type="knex_wait">
                        <field name="SECONDS">1</field>
                        <next>
                          <block type="knex_output_value">
                            <field name="OUTPUT">0</field>
                            <field name="VALUE">off</field>
                            <next>
                              <block type="knex_play_note">
                                <field name="NOTE">C4</field>
                                <field name="DURATION">0.5</field>
                                <next>
                                  <block type="knex_stop_motors">
                                    <field name="MOTOR">A</field>
                                    <next>
                                      <block type="knex_wait">
                                        <field name="SECONDS">0.5</field>
                                        <next>
                                          <block type="knex_motor_run">
                                            <field name="MOTOR">A</field>
                                            <field name="DIRECTION">fwd</field>
                                            <field name="SPEED">100</field>
                                            <next>
                                              <block type="knex_output_value">
                                                <field name="OUTPUT">0</field>
                                                <field name="VALUE">yellow</field>
                                                <next>
                                                  <block type="knex_wait">
                                                    <field name="SECONDS">1</field>
                                                    <next>
                                                      <block type="knex_output_value">
                                                        <field name="OUTPUT">0</field>
                                                        <field name="VALUE">off</field>
                                                        <next>
                                                          <block type="knex_stop_motors">
                                                            <field name="MOTOR">A</field>
                                                            <next>
                                                              <block type="knex_wait">
                                                                <field name="SECONDS">0.5</field>
                                                                <next>
                                                                  <block type="knex_motor_run">
                                                                    <field name="MOTOR">A</field>
                                                                    <field name="DIRECTION">fwd</field>
                                                                    <field name="SPEED">100</field>
                                                                    <next>
                                                                      <block type="knex_output_value">
                                                                        <field name="OUTPUT">0</field>
                                                                        <field name="VALUE">yellow</field>
                                                                        <next>
                                                                          <block type="knex_wait">
                                                                            <field name="SECONDS">1</field>
                                                                            <next>
                                                                              <block type="knex_output_value">
                                                                                <field name="OUTPUT">0</field>
                                                                                <field name="VALUE">off</field>
                                                                                <next>
                                                                                  <block type="knex_stop_motors">
                                                                                    <field name="MOTOR">A</field>
                                                                                    <next>
                                                                                      <block type="knex_wait">
                                                                                        <field name="SECONDS">0.5</field>
                                                                                      </block>
                                                                                    </next>
                                                                                  </block>
                                                                                </next>
                                                                              </block>
                                                                            </next>
                                                                          </block>
                                                                        </next>
                                                                      </block>
                                                                    </next>
                                                                  </block>
                                                                </next>
                                                              </block>
                                                            </next>
                                                          </block>
                                                        </next>
                                                      </block>
                                                    </next>
                                                  </block>
                                                </next>
                                              </block>
                                            </next>
                                          </block>
                                        </next>
                                      </block>
                                    </next>
                                  </block>
                                </next>
                              </block>
                            </next>
                          </block>
                        </next>
                      </block>
                    </next>
                  </block>
                </next>
              </block>
            </statement>
          </block>
        </xml>"""
        manifest = library.compile_workspace(workspace_xml, "Pulse Motor A")
        package = library.CompiledProgram.from_manifest(manifest)
        self.assertEqual(package.metadata["motorPorts"], ["A"])
        self.assertEqual(package.metadata["outputChannels"], [0])
        listing = library.disassemble_program(package, strict=True)
        self.assertEqual(listing.count("run A:fwd@100"), 3)
        self.assertGreaterEqual(listing.count("run A:stop@0"), 3)

        with self.assertRaisesRegex(ValueError, "Stop motor target must be all, A, B, C, or D"):
            library.compile_workspace(
                '<xml><block type="knex_start"><statement name="DO"><block type="knex_stop_motors"><field name="MOTOR">E</field></block></statement></block></xml>',
                "Invalid Stop Target",
            )

    def test_python_compiler_lowers_knex_beacon_linear_and_while(self):
        linear_xml = (
            '<xml><block type="knex_start"><statement name="DO">'
            '<block type="knex_beacon"><field name="VALUE">green</field></block>'
            '</statement></block></xml>'
        )
        manifest = library.compile_workspace(linear_xml, "Beacon Linear")
        self.assertEqual(manifest["outputChannels"], [0, 1])
        pkg = library.CompiledProgram.from_manifest(manifest)
        self.assertEqual(pkg.control_program[48], 32)
        self.assertEqual(pkg.control_program[49], 32)
        self.assertIn(bytes([0x08, 0x00, 0x02, 4, 4]), pkg.control_program[136:manifest["controlProgramLength"]])

        while_xml = (
            '<xml><block type="knex_start"><statement name="DO">'
            '<block type="knex_while"><field name="CONDITION">distance(1) &lt; 200</field>'
            '<field name="MAX_ITERATIONS">2</field><statement name="DO">'
            '<block type="knex_beacon"><field name="VALUE">red</field></block>'
            '</statement></block></statement></block></xml>'
        )
        while_manifest = library.compile_workspace(while_xml, "Beacon Loop")
        self.assertEqual(while_manifest["outputChannels"], [0, 1])
        while_pkg = library.CompiledProgram.from_manifest(while_manifest)
        self.assertIn(bytes([1, 1]), while_pkg.control_program[136:while_manifest["controlProgramLength"]])

    def test_knex_box_beacon_and_text_parser(self):
        box = library.KnexBox("SDK Beacon Test")
        box.beacon("ok").wait(0.2).beacon("caution").beacon("off")
        compiled = box.compile()
        self.assertEqual(compiled.metadata["outputChannels"], [0, 1])

        text_compiled = library.compile_text("beacon status ok\nwait 0.2\nbeacon red\n", name="Text Beacon")
        self.assertEqual(text_compiled.metadata["outputChannels"], [0, 1])
        self.assertIn(bytes([4, 4]), text_compiled.control_program[136:text_compiled.control_program_length])
        self.assertIn(bytes([1, 1]), text_compiled.control_program[136:text_compiled.control_program_length])


if __name__ == "__main__":
    unittest.main()
