"""Tests for Firmware Frontier tokens, opcodes, and expressions.

Covers:
  - Disassembly of all 0x08 sensor/telemetry subtypes (distance, color, light, sound, mic, motors, outputs).
  - Disassembly of 0x06 special variable tokens (elapsed_time, random, token_fc, token_fd).
  - Expression compilation for all hardware reads and tokens.
  - Fluent KnexBox helper and conditional methods.
"""

from __future__ import annotations

import unittest

from knexflow_library.box import KnexBox
from knexflow_library.compiler import _compile_expression
from knexflow_library.disassembler import disassemble_bytecode, disassemble_program


class TestFirmwareFrontiersTokens(unittest.TestCase):
    """Test suite for Milestone 41 expanded bytecode token capabilities."""

    def test_disassembler_0x08_subtypes(self) -> None:
        """Disassembler correctly renders all 0x08 hardware read subtypes."""
        # Program: MAKE var5 = <expr>; STOP_ALL
        # Header (136 bytes) + instructions
        header = bytearray(136)
        header[0:2] = (136).to_bytes(2, "big")

        test_cases = [
            (b"\x08\x01", "sensor(2)"),
            (b"\x08\x12", "color1(3)"),
            (b"\x08\x23", "color2(4)"),
            (b"\x08\x30", "light1(1)"),
            (b"\x08\x41", "light2(2)"),
            (b"\x08\x52", "light_diff(3)"),
            (b"\x08\x60", "button(1)"),
            (b"\x08\x70", "sound(1)"),
            (b"\x08\x76", "mic()"),
            (b"\x08\x90", "motor_speed('A')"),
            (b"\x08\x91", "motor_speed('B')"),
            (b"\x08\xA0", "motor_dir('A')"),
            (b"\x08\xA3", "motor_dir('D')"),
            (b"\x08\xB0", "output_color(0)"),
            (b"\x08\xB1", "output_color(1)"),
            (b"\x08\xC0", "color_range(1)"),
            (b"\x06\xFA", "elapsed_time()"),
            (b"\x06\xFB", "random()"),
            (b"\x06\xFC", "token_fc()"),
            (b"\x06\xFD", "token_fd()"),
        ]

        for rpn_bytes, expected_repr in test_cases:
            code = bytearray(header)
            # 0x0D MAKE: 1 var, id 5, rpn, 0x10
            make_bytes = bytes([0x0D, 0x00, 0x01, 0x01, 0x05]) + rpn_bytes + b"\x10"
            stop_bytes = bytes([0x04, 0x00, 0x02])
            code.extend(make_bytes)
            code.extend(stop_bytes)

            instructions = disassemble_bytecode(code, usable_length=len(code))
            listing = "\n".join(instr.format_line() for instr in instructions)
            self.assertIn(expected_repr, listing)

    def test_expression_compiler_tokens(self) -> None:
        """Compiler accurately produces canonical RPN bytes for all hardware tokens."""
        cases = [
            ("distance(1)", b"\x08\x00\x10"),
            ("sensor(2)", b"\x08\x01\x10"),
            ("color1(3)", b"\x08\x12\x10"),
            ("colour2(4)", b"\x08\x23\x10"),
            ("light1(1)", b"\x08\x30\x10"),
            ("light2(2)", b"\x08\x41\x10"),
            ("light_diff(3)", b"\x08\x52\x10"),
            ("button(1)", b"\x08\x60\x10"),
            ("switch(2)", b"\x08\x61\x10"),
            ("sound(1)", b"\x08\x70\x10"),
            ("sound(7)", b"\x08\x76\x10"),
            ("mic()", b"\x08\x76\x10"),
            ("motor_speed('A')", b"\x08\x90\x10"),
            ("motor_speed('B')", b"\x08\x91\x10"),
            ("motor_dir('C')", b"\x08\xA2\x10"),
            ("output_color(0)", b"\x08\xB0\x10"),
            ("output_color(1)", b"\x08\xB1\x10"),
            ("color_range(1)", b"\x08\xC0\x10"),
            ("elapsed_time()", b"\x06\xFA\x10"),
            ("random()", b"\x06\xFB\x10"),
            ("token_fc()", b"\x06\xFC\x10"),
            ("token_fd()", b"\x06\xFD\x10"),
        ]

        for expr_str, expected_bytes in cases:
            compiled = _compile_expression(expr_str, "Test")
            self.assertEqual(compiled, expected_bytes, f"Failed for {expr_str}")

    def test_knex_box_fluent_conditions(self) -> None:
        """KnexBox fluent API builds valid conditions for all new telemetry reads."""
        box = KnexBox("FluentFrontiers")
        with box.if_sound(port=7, op=">", threshold=50):
            box.output(0, "green")

        with box.if_light(port=1, op="<", threshold=20, chip=0):
            box.output(0, "red")

        with box.if_light_diff(port=1, op=">", threshold=15):
            box.output(0, "yellow")

        with box.if_color(port=1, op="==", color=2, chip=1):
            box.output(0, "red")

        with box.if_motor_speed("A", ">", 30):
            box.motor("A", speed=50)

        with box.if_motor_direction("B", "==", 1):
            box.motor("B", speed=40)

        with box.if_output_color(0, "==", 4):
            box.beep()

        program = box.compile()
        self.assertGreater(program.control_program_length, 136)

        # Disassemble and verify representation
        listing = disassemble_program(program)
        self.assertIn("mic() > 50", listing)
        self.assertIn("light1(1) < 20", listing)
        self.assertIn("light_diff(1) > 15", listing)
        self.assertIn("color2(1) == 2", listing)
        self.assertIn("motor_speed('A') > 30", listing)
        self.assertIn("motor_dir('B') == 1", listing)
        self.assertIn("output_color(0) == 4", listing)


if __name__ == "__main__":
    unittest.main()
