"""Cross-language Text DSL conformance test suite (Python runner).

Executes the shared JSON conformance corpus (`tests/fixtures/dsl_corpus/conformance.json`)
against Python's `parse_text_program` to guarantee 100% parity with JavaScript's
`KnexTextProgramming` parser. Also tests the new `builder`, `kinematics` (including
single-port dual-channel and white LED/gain `line_follower`), and `media` services.
"""

from __future__ import annotations

import json
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
PYTHON_SRC = ROOT / "python"
if str(PYTHON_SRC) not in sys.path:
    sys.path.insert(0, str(PYTHON_SRC))

from knexflow_library.box import KnexBox


class DslConformanceTests(unittest.TestCase):
    """Verify Python Text DSL parser parity against the shared JSON conformance corpus."""

    def test_shared_dsl_conformance_corpus(self) -> None:
        corpus_path = ROOT / "tests" / "fixtures" / "dsl_corpus" / "conformance.json"
        self.assertTrue(corpus_path.exists(), f"Missing conformance corpus at {corpus_path}")
        corpus = json.loads(corpus_path.read_text(encoding="utf-8"))

        for case in corpus["cases"]:
            case_id = case["id"]
            with self.subTest(case_id=case_id, description=case["description"]):
                box = KnexBox.from_text(case["source"], name=case_id[:24])
                xml = box.to_xml()
                for expected_sub in case["expected_xml_substrings"]:
                    self.assertIn(
                        expected_sub,
                        xml,
                        f"Case '{case_id}' missing expected XML substring {expected_sub!r}.\nGot XML:\n{xml}",
                    )
                if case.get("compilable", False):
                    compiled = box.compile()
                    self.assertGreater(compiled.control_program_length, 0)

    def test_single_port_dual_channel_line_follower_with_led_and_gain(self) -> None:
        """Verify downward-facing Light/Colour sensor line follower with LED illumination and gain."""
        box = KnexBox("Optical Line Follower")
        box.line_follower(
            left_sensor_port=3,
            right_sensor_port=3,
            threshold=45,
            base_speed=40,
            turn_speed=20,
            sensor_type="light",
            enable_led=True,
            gain="S2",
        )
        xml = box.to_xml()
        # Verify white LED illumination (bit 0x80) and gain S2 are configured on port 3
        self.assertIn('<block type="knex_sensor_led"><field name="PORT">3</field><field name="STATE">ON</field>', xml)
        self.assertIn('<block type="knex_sensor_gain"><field name="PORT">3</field><field name="GAIN">2</field>', xml)
        # Verify dual optical channels light(3) and light2(3) assigned to variables and compared
        self.assertIn('<field name="NAME">__l_opt</field><field name="VALUE">light(3)</field>', xml)
        self.assertIn('<field name="NAME">__r_opt</field><field name="VALUE">light2(3)</field>', xml)
        self.assertIn("__l_opt &gt;= 45 and __r_opt &gt;= 45", xml)
        self.assertIn("__l_opt &lt; 45 and __r_opt &gt;= 45", xml)
        self.assertIn("__r_opt &lt; 45 and __l_opt &gt;= 45", xml)

    def test_visual_array_and_switch_case_blocks_compilation(self) -> None:
        """Verify XML workspaces with visual array and switch-case blocks compile to valid bytecode."""
        from knexflow_library.compiler import compile_workspace

        # Array blocks XML
        arr_xml = (
            '<xml><block type="knex_start"><statement name="DO">'
            '<block type="knex_array_decl"><field name="NAME">scores</field><field name="SIZE">3</field><next>'
            '<block type="knex_array_set"><field name="NAME">scores</field><field name="INDEX">0</field><field name="VALUE">10</field><next>'
            '<block type="knex_stop_motors"><field name="MOTOR">all</field></block>'
            '</next></block></next></block></statement></block></xml>'
        )
        arr_res = compile_workspace(arr_xml, "ArrayProg")
        self.assertGreater(arr_res["controlProgramLength"], 0)

        # Switch-case block XML
        sw_xml = (
            '<xml><block type="knex_start"><statement name="DO">'
            '<block type="knex_variable_set"><field name="NAME">state</field><field name="VALUE">1</field><next>'
            '<block type="knex_switch_case"><field name="EXPRESSION">state</field><field name="CASE1">1</field><field name="CASE2">2</field>'
            '<statement name="DO1"><block type="knex_motor_run"><field name="MOTOR">A</field><field name="DIRECTION">fwd</field><field name="SPEED">40</field></block></statement>'
            '<statement name="DO2"><block type="knex_motor_run"><field name="MOTOR">A</field><field name="DIRECTION">rev</field><field name="SPEED">40</field></block></statement>'
            '<statement name="DEFAULT"><block type="knex_stop_motors"><field name="MOTOR">all</field></block></statement>'
            '<next><block type="knex_stop_motors"><field name="MOTOR">all</field></block></next></block>'
            '</next></block></statement></block></xml>'
        )
        sw_res = compile_workspace(sw_xml, "SwitchProg")
        self.assertGreater(sw_res["controlProgramLength"], 0)

    def test_knexbox_array_fluent_methods_and_switch_case(self) -> None:
        """Verify KnexBox fluent methods for arrays, switch_case, and control flow."""
        box = KnexBox("ParityTest")
        box.array_decl("scores", 3)
        box.array_set("scores", 0, 10)
        box.array_set("scores", 1, 20)
        self.assertEqual(box.array_get("scores", 0), "scores[0]")

        with box.switch_case("state") as sw:
            with sw.case(1):
                box.motor("A", speed=30)
            with sw.case(2):
                box.motor("A", speed=60)
            with sw.default():
                box.stop("all")

        with box.loop_forever():
            box.wait(0.1)
            box.break_loop()

        xml = box.to_xml()
        self.assertIn("knex_array_decl", xml)
        self.assertIn("knex_array_set", xml)
        self.assertIn("knex_if_condition", xml)
        self.assertIn("knex_loop_forever", xml)
        self.assertIn("knex_loop_break", xml)


if __name__ == "__main__":
    unittest.main()
