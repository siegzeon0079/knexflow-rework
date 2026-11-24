"""Tests for Differential Optical Sensing & Dynamic Ambient Tare macros."""

import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "python"))

from knexflow_library.box import KnexBox
from knexflow_library.compiler import compile_workspace
from knexflow_library.parser import parse_text


class TestOpticalTareAndDiff(unittest.TestCase):
    def test_sdk_tare_optical_and_differential_line_follower_compile(self):
        box = KnexBox("DiffTareSDK")
        box.tare_optical(port=2, var_name="baseline", channel="light", enable_led=True)
        box.differential_line_follower(port=2, margin=12, base_speed=45, turn_speed=18, max_iterations=10)
        compiled = box.compile()
        cp = compiled.control_program
        body = cp[136 : compiled.control_program_length]

        self.assertEqual(cp[31 + 2], 2)  # Sensor port 2 = colour/light (ID 2)
        self.assertEqual(cp[56 + 1], 0x80)  # Sensor port 2 LED ON
        self.assertIn(bytes([0x08, 0x31]), body)  # light(2)
        self.assertIn(bytes([0x08, 0x41]), body)  # light2(2)
        self.assertIn(bytes([0x08, 0x51]), body)  # lightdiff(2)

    def test_kinexbasic_tare_and_follow_line_diff_compile(self):
        src = "\n".join([
            "drivetrain left=A right=B wheel_dia=5.4 track=13.5",
            "tare light(1) into baseline",
            "follow_line_diff port 1 margin 15 speed 40 turn 15 iterations 12",
            "stop all",
        ])
        box = parse_text(src, name="DiffTareKBAS")
        compiled = box.compile()
        cp = compiled.control_program
        body = cp[136 : compiled.control_program_length]

        self.assertEqual(cp[31 + 1], 2)
        self.assertEqual(cp[56 + 0], 0x80)
        self.assertIn(bytes([0x08, 0x30]), body)  # light(1)
        self.assertIn(bytes([0x08, 0x40]), body)  # light2(1)
        self.assertIn(bytes([0x08, 0x50]), body)  # lightdiff(1)

    def test_blockly_xml_macro_blocks_compile(self):
        xml = """
        <xml xmlns="https://developers.google.com/blockly/xml">
          <block type="knex_start">
            <statement name="DO">
              <block type="knex_optical_tare">
                <field name="CHANNEL">lightdiff</field>
                <field name="PORT">3</field>
                <field name="VAR">ambient_diff</field>
                <field name="LED">ON</field>
                <next>
                  <block type="knex_follow_line_diff">
                    <field name="PORT">3</field>
                    <field name="MARGIN">14</field>
                    <field name="SPEED">42</field>
                    <field name="TURN_SPEED">16</field>
                    <field name="MAX_ITERATIONS">8</field>
                  </block>
                </next>
              </block>
            </statement>
          </block>
        </xml>
        """
        manifest = compile_workspace(xml, program_name="DiffMacroXml")
        import base64

        cp = base64.b64decode(manifest["controlProgram"])
        body = cp[136 : manifest["controlProgramLength"]]
        self.assertEqual(cp[31 + 3], 2)
        self.assertEqual(cp[56 + 2], 0x80)
        self.assertIn(bytes([0x08, 0x32]), body)
        self.assertIn(bytes([0x08, 0x42]), body)
        self.assertIn(bytes([0x08, 0x52]), body)


if __name__ == "__main__":
    unittest.main()
