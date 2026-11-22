"""Unit tests for the Compiler Intermediate Representation (IR) and Two-Pass Assembler."""

from __future__ import annotations

from datetime import datetime, timezone
import unittest

from knexflow_library.codegen import (
    AssemblyError,
    assemble_ir,
    build_control_program,
)
from knexflow_library.disassembler import disassemble_bytecode
from knexflow_library.ir import (
    Instruction,
    Label,
    Opcode,
    ProgramIR,
    PROGRAM_HEADER_LENGTH,
)


class CompilerIRTests(unittest.TestCase):
    """Tests for symbolic IR construction and 2-pass assembly."""

    def test_linear_instruction_assembly(self) -> None:
        """Assembling linear instructions without branches produces exact byte streams."""
        ir = ProgramIR(program_name="LinearTest")
        # NOP instruction (opcode 0x07, compile_id 1)
        ir.add_instruction(Instruction(Opcode.NOP, compile_id=1))
        # STOP_ALL_THREADS (opcode 0x04, compile_id 2)
        ir.add_instruction(Instruction(Opcode.STOP_ALL_THREADS, compile_id=2))

        code, labels = assemble_ir(ir, base_address=136)
        # Expected:
        # Instr 1: [0x07, 0x00, 0x01] (3 bytes, addr 136..138)
        # Instr 2: [0x04, 0x00, 0x02] (3 bytes, addr 139..141)
        self.assertEqual(bytes(code), bytes([0x07, 0x00, 0x01, 0x04, 0x00, 0x02]))
        self.assertEqual(len(code), 6)

    def test_forward_and_backward_branch_resolution(self) -> None:
        """Forward and backward labels are accurately resolved in pass 2."""
        ir = ProgramIR(program_name="LoopTest")

        loop_start = Label("loop_start")
        loop_end = Label("loop_end")

        ir.add_label(loop_start)  # Address: 136
        # Instr 1: NOP at 136, jumping forward to loop_end
        ir.add_instruction(
            Instruction(Opcode.NOP, compile_id=10, goto_target=loop_end)
        )  # Length: 1 (header 0x87) + 2 (id) + 2 (goto) = 5 bytes -> 136..140

        # Instr 2: NOP inside loop at 141, jumping back to loop_start
        ir.add_instruction(
            Instruction(Opcode.NOP, compile_id=20, goto_target=loop_start)
        )  # Length: 5 bytes -> 141..145

        ir.add_label(loop_end)  # Address: 146
        # Instr 3: STOP at 146
        ir.add_instruction(Instruction(Opcode.STOP_THREAD, compile_id=30))  # 3 bytes -> 146..148

        package, label_map = build_control_program(ir)

        self.assertEqual(label_map["loop_start"], 136)
        self.assertEqual(label_map["loop_end"], 146)

        # Disassemble and verify roundtrip
        instructions = disassemble_bytecode(package, strict=True)
        self.assertEqual(len(instructions), 3)

        self.assertEqual(instructions[0].opcode, Opcode.NOP)
        self.assertEqual(instructions[0].goto_target, 146)

        self.assertEqual(instructions[1].opcode, Opcode.NOP)
        self.assertEqual(instructions[1].goto_target, 136)

        self.assertEqual(instructions[2].opcode, Opcode.STOP_THREAD)
        self.assertIsNone(instructions[2].goto_target)

    def test_decision_instruction_with_symbolic_operands(self) -> None:
        """DECISION (0x0E) instruction resolves both false_target and true_target."""
        ir = ProgramIR()

        true_branch = Label("true_branch")
        false_branch = Label("false_branch")
        rejoin = Label("rejoin")

        # Decision instruction:
        # header = 0x8E (opcode 0x0E with GOTO_FLAG to true_branch)
        # compile_id = 1
        # operands:
        #   comparator: 0 (==) [1 byte]
        #   false_target: Label(false_branch) [2 bytes]
        #   left_expr RPN: const 10.0 [0x07, float32, 0x10]
        #   right_expr RPN: const 10.0 [0x07, float32, 0x10]
        # goto_target: true_branch [2 bytes]
        import struct
        rpn_10 = bytes([0x07]) + struct.pack(">f", 10.0) + bytes([0x10])

        dec_instr = Instruction(
            Opcode.DECISION,
            compile_id=1,
            operands=[bytes([0]), rpn_10, rpn_10, false_branch],
            goto_target=true_branch,
        )
        ir.add_instruction(dec_instr)

        # True branch code
        ir.add_label(true_branch)
        ir.add_instruction(Instruction(Opcode.NOP, compile_id=2, goto_target=rejoin))

        # False branch code
        ir.add_label(false_branch)
        ir.add_instruction(Instruction(Opcode.NOP, compile_id=3, goto_target=rejoin))

        # Rejoin
        ir.add_label(rejoin)
        ir.add_instruction(Instruction(Opcode.STOP_THREAD, compile_id=4))

        package, label_map = build_control_program(ir)

        instructions = disassemble_bytecode(package, strict=True)
        dec_dis = instructions[0]

        self.assertEqual(dec_dis.opcode, Opcode.DECISION)
        self.assertEqual(dec_dis.goto_target, label_map["true_branch"])
        self.assertEqual(dec_dis.operands["false_target"], label_map["false_branch"])

    def test_undefined_label_raises_assembly_error(self) -> None:
        """Referencing an undefined label raises a descriptive AssemblyError."""
        ir = ProgramIR()
        ir.add_instruction(
            Instruction(Opcode.NOP, compile_id=1, goto_target=Label("missing_target"))
        )

        with self.assertRaises(AssemblyError) as ctx:
            assemble_ir(ir)
        self.assertIn("missing_target", str(ctx.exception))

    def test_duplicate_label_raises_assembly_error(self) -> None:
        """Defining the same label twice raises an AssemblyError."""
        ir = ProgramIR()
        ir.add_label("label_1")
        ir.add_instruction(Instruction(Opcode.NOP, compile_id=1))
        ir.add_label("label_1")

        with self.assertRaises(AssemblyError) as ctx:
            assemble_ir(ir)
        self.assertIn("Duplicate label", str(ctx.exception))

    def test_control_program_header_generation(self) -> None:
        """Full control program packaging correctly populates all 136 header fields."""
        fixed_time = datetime(2026, 11, 6, 15, 30, 45, tzinfo=timezone.utc)
        ir = ProgramIR(
            program_name="IR Header Test",
            required_motors={0, 1},  # Motors A and B
            required_outputs={2},     # Output 2
            required_sensors={1: 140, 2: 138},  # Port 1: Light, Port 2: Distance
            configured_sensor_leds={1: True},   # Optical sensor white illumination LED
            configured_sensor_gains={1: 2},     # Gain setting S2
        )
        ir.add_instruction(Instruction(Opcode.STOP_ALL_THREADS, compile_id=100))

        package, labels = build_control_program(ir, timestamp=fixed_time)

        self.assertEqual(len(package), 32768)

        # Base address offset
        base_addr = int.from_bytes(package[0:2], "big")
        self.assertEqual(base_addr, PROGRAM_HEADER_LENGTH)

        # Timestamp bytes (YY, MM, DD, HH, MM, SS)
        self.assertEqual(list(package[65:71]), [26, 11, 6, 15, 30, 45])

        # Program name (UTF-16BE)
        name_len = package[71]
        self.assertEqual(name_len, len("IR Header Test"))
        name_raw = package[72 : 72 + name_len * 2]
        self.assertEqual(name_raw.decode("utf-16-be"), "IR Header Test")

        # Motor bits: Motor A (40) and Motor B (41) should be 16
        self.assertEqual(package[40], 16)
        self.assertEqual(package[41], 16)
        self.assertEqual(package[42], 0)

        # Output bits: Output 2 (50) should be 32
        self.assertEqual(package[50], 32)
        self.assertEqual(package[48], 0)

        # Sensors: Port 1 = 140, Port 2 = 138
        self.assertEqual(package[32], 140)
        self.assertEqual(package[33], 138)

        # Optical light sensor LED and Gain at Port 1 (56):
        # 0x80 (LED active) | 2 (Gain) = 0x82 (130)
        self.assertEqual(package[56], 0x82)

        # Bytecode payload at offset 136
        self.assertEqual(package[136:139], bytes([0x04, 0x00, 100]))

    def test_controls_if_in_thread_and_main(self) -> None:
        import base64
        from knexflow_library.compiler import compile_workspace

        xml = """
        <xml xmlns="https://developers.google.com/blockly/xml">
          <block type="knex_start">
            <statement name="DO">
              <block type="knex_motor_run">
                <field name="MOTOR">B</field>
                <field name="DIRECTION">rev</field>
                <field name="SPEED">100</field>
                <next>
                  <block type="knex_motor_run">
                    <field name="MOTOR">D</field>
                    <field name="DIRECTION">rev</field>
                    <field name="SPEED">100</field>
                    <next>
                      <block type="knex_wait">
                        <field name="SECONDS">1</field>
                        <next>
                          <block type="knex_stop_motors">
                            <field name="MOTOR">all</field>
                          </block>
                        </next>
                      </block>
                    </next>
                  </block>
                </next>
              </block>
            </statement>
          </block>
          <block type="knex_thread_def">
            <field name="NAME">thread_1</field>
            <statement name="DO">
              <block type="controls_if">
                <mutation elseif="1" else="1"></mutation>
                <value name="IF0">
                  <block type="logic_compare">
                    <field name="OP">EQ</field>
                    <value name="A">
                      <block type="knex_button_value">
                        <field name="PORT">4</field>
                      </block>
                    </value>
                    <value name="B">
                      <shadow type="math_number"><field name="NUM">0</field></shadow>
                      <block type="math_number"><field name="NUM">1</field></block>
                    </value>
                  </block>
                </value>
                <statement name="DO0">
                  <block type="knex_play_melody">
                    <field name="MELODY">oiia_cat</field>
                    <field name="VOLUME">100</field>
                  </block>
                </statement>
                <value name="IF1">
                  <block type="logic_compare">
                    <field name="OP">LT</field>
                    <value name="A">
                      <block type="knex_sensor_value">
                        <field name="PORT">1</field>
                      </block>
                    </value>
                    <value name="B">
                      <block type="math_number"><field name="NUM">120</field></block>
                    </value>
                  </block>
                </value>
                <statement name="DO1">
                  <block type="knex_beacon">
                    <field name="VALUE">green</field>
                  </block>
                </statement>
                <statement name="ELSE">
                  <block type="knex_beacon">
                    <field name="VALUE">red</field>
                  </block>
                </statement>
              </block>
            </statement>
          </block>
        </xml>
        """
        manifest = compile_workspace(xml, "Controls If Thread Test")
        raw = base64.b64decode(manifest["controlProgram"])
        self.assertEqual(len(raw), 32768)
        self.assertTrue(0x0E in raw[136:] or 0x8E in raw[136:])
        self.assertTrue(0x0A in raw[136:] or 0x8A in raw[136:])
        self.assertGreater(manifest.get("soundLength", 0), 0)

        # Also verify single-thread controls_if directly beneath knex_start
        single_xml = """
        <xml xmlns="https://developers.google.com/blockly/xml">
          <block type="knex_start">
            <statement name="DO">
              <block type="controls_if">
                <value name="IF0">
                  <block type="logic_compare">
                    <field name="OP">EQ</field>
                    <value name="A">
                      <block type="knex_button_value"><field name="PORT">4</field></block>
                    </value>
                    <value name="B">
                      <block type="math_number"><field name="NUM">1</field></block>
                    </value>
                  </block>
                </value>
                <statement name="DO0">
                  <block type="knex_wait"><field name="SECONDS">1</field></block>
                </statement>
              </block>
            </statement>
          </block>
        </xml>
        """
        single_manifest = compile_workspace(single_xml, "Controls If Main Test")
        single_raw = base64.b64decode(single_manifest["controlProgram"])
        self.assertEqual(len(single_raw), 32768)
        self.assertTrue(0x0E in single_raw[136:] or 0x8E in single_raw[136:])


if __name__ == "__main__":
    unittest.main()
