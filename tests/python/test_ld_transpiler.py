"""Tests for IEC 61131-3 Ladder Diagram (LD) Dual-Mode Transpiler & Compiler Lowering."""

import sys
from pathlib import Path

# Ensure local workspace python package is loaded first
REPO_ROOT = Path(__file__).resolve().parents[2]
if str(REPO_ROOT / "python") not in sys.path:
    sys.path.insert(0, str(REPO_ROOT / "python"))

import unittest

from knexflow_library import (
    BlockType,
    Coil,
    CoilType,
    Contact,
    ContactType,
    FunctionBlock,
    LadderDiagram,
    ParallelBranch,
    Rung,
    compile_ld_to_bytecode,
    compile_text,
    create_3wire_motor_starter,
    create_timer_delayed_start,
    kinexbasic_to_ld,
    ld_to_kinexbasic,
    tag_to_edge_var,
    tag_to_hardware_token,
    tag_to_motor_port,
)


class TestLdTranspiler(unittest.TestCase):
    """Test suite for bidirectional LD transpilation and hardware bytecode compilation."""

    def test_transpile_3wire_motor_starter_to_kinexbasic(self):
        diagram = create_3wire_motor_starter()
        kbas = ld_to_kinexbasic(diagram, scan_rate_hz=50, speed=100)

        self.assertIn("loop:", kbas)
        self.assertIn("button(1) == 1", kbas)
        self.assertIn("button(2) == 0", kbas)
        self.assertIn("motor_a == 1", kbas)
        self.assertIn("motor A forward 100", kbas)
        self.assertIn("stop motor A", kbas)
        self.assertIn("wait 0.02", kbas)

        # Verify compiled program parses and compiles to 32KB controller firmware
        compiled = compile_text(kbas)
        self.assertEqual(len(compiled.bytecode), 32768)

    def test_transpile_timer_delayed_start_to_kinexbasic(self):
        diagram = create_timer_delayed_start(delay_ms=1500)
        kbas = ld_to_kinexbasic(diagram, scan_rate_hz=50)

        self.assertIn("t1_et = t1_et + 20", kbas)
        self.assertIn("t1_et >= 1500", kbas)
        self.assertIn("set t1_q = 1", kbas)
        self.assertIn("t1_q == 1", kbas)
        self.assertIn("motor A forward 100", kbas)

        compiled = compile_text(kbas)
        self.assertEqual(len(compiled.bytecode), 32768)

    def test_reverse_transpilation_kinexbasic_to_ld(self):
        kbas = """
set motor_a = 0
loop:
    if (button(1) == 1 or motor_a == 1) and button(2) == 0:
        motor A forward 100
    else:
        stop motor A
    wait 0.02
"""
        diagram = kinexbasic_to_ld(kbas)
        self.assertEqual(len(diagram.rungs), 1)

        rung = diagram.rungs[0]
        self.assertGreaterEqual(len(rung.elements), 2)

        # Verify parallel branch reconstructed
        branch = next((el for el in rung.elements if el.type in ("branch", "parallel_branch")), None)
        self.assertIsNotNone(branch)
        self.assertEqual(len(branch.branches), 2)

        # Verify coil reconstructed
        coil = next((el for el in rung.elements if el.type == "coil"), None)
        self.assertIsNotNone(coil)
        self.assertEqual(coil.tag, "%Q0.0")
        self.assertEqual(coil.coil_type, CoilType.NORMAL)

    def test_set_and_reset_coils(self):
        diagram = LadderDiagram(title="Set Reset Test")
        rung0 = diagram.add_rung("Rung 0: Set latch")
        rung0.add_element(Contact(contact_type=ContactType.NO, tag="%I1.1"))
        rung0.add_element(Coil(coil_type=CoilType.SET, tag="%Q0.0"))

        rung1 = diagram.add_rung("Rung 1: Reset latch")
        rung1.add_element(Contact(contact_type=ContactType.NO, tag="%I1.2"))
        rung1.add_element(Coil(coil_type=CoilType.RESET, tag="%Q0.0"))

        kbas = ld_to_kinexbasic(diagram)
        self.assertIn("button(1) == 1:", kbas)
        self.assertIn("motor A forward 100", kbas)
        self.assertIn("button(2) == 1:", kbas)
        self.assertIn("stop motor A", kbas)
        self.assertNotIn("else:", kbas)

        compiled = compile_text(kbas)
        self.assertEqual(len(compiled.bytecode), 32768)

    def test_counter_and_edge_contacts(self):
        diagram = LadderDiagram(title="Counter and Edge Test")
        rung0 = diagram.add_rung("Rung 0: Pulse counter")
        rung0.add_element(Contact(contact_type=ContactType.RISING, tag="%I1.1"))
        rung0.add_element(FunctionBlock(
            block_type=BlockType.CTU,
            tag="C1",
            parameters={"PV": 10},
        ))

        rung1 = diagram.add_rung("Rung 1: Done indicator")
        rung1.add_element(Contact(contact_type=ContactType.NO, tag="C1.Q"))
        rung1.add_element(Coil(coil_type=CoilType.NEGATED, tag="%Q0.1"))

        kbas = ld_to_kinexbasic(diagram, scan_rate_hz=25)
        self.assertIn("c1_cv = c1_cv + 1", kbas)
        self.assertIn("c1_cv >= 10", kbas)
        self.assertIn("c1_q == 1", kbas)
        self.assertIn("stop motor B", kbas)
        self.assertIn("motor B forward 100", kbas)
        self.assertIn("wait 0.04", kbas)
        self.assertIn("set button_1_prev = button(1)", kbas)

        compiled = compile_text(kbas)
        self.assertEqual(len(compiled.bytecode), 32768)

    def test_tag_mapping_helpers(self):
        diagram = LadderDiagram()
        diagram.add_tag("StartPB", "%I1.3")
        diagram.add_tag("ConveyorMotor", "%Q0.2")

        self.assertEqual(tag_to_hardware_token("StartPB", diagram), "button(3)")
        self.assertEqual(tag_to_hardware_token("ConveyorMotor", diagram), "motor_c")
        self.assertEqual(tag_to_motor_port("ConveyorMotor", diagram), "C")
        self.assertIsNone(tag_to_motor_port("StartPB", diagram))
        self.assertEqual(tag_to_edge_var("StartPB", diagram), "button_3_prev")

    def test_compile_ld_to_bytecode_direct(self):
        diagram = create_3wire_motor_starter()
        bytecode = compile_ld_to_bytecode(diagram, scan_rate_hz=50)

        self.assertIsInstance(bytecode, bytes)
        self.assertEqual(len(bytecode), 32768)

    def test_reverse_transpile_events_and_while(self):
        kbas = "\n".join([
            "when button(1) pressed:",
            "  motor A forward 100",
            "endwhen",
            "when button(2) released:",
            "  motor A stop",
            "endwhen",
            "when distance(1) < 25:",
            "  motor B reverse 80",
            "endwhen",
        ])

        diagram = kinexbasic_to_ld(kbas, title="Event Driven System")
        self.assertEqual(len(diagram.rungs), 3)

        rung0 = diagram.rungs[0]
        self.assertEqual(rung0.elements[0].type, "contact")
        self.assertEqual(rung0.elements[0].contact_type, ContactType.RISING)
        self.assertEqual(rung0.elements[0].tag, "%I1.1")
        self.assertEqual(rung0.elements[1].tag, "%Q0.0")

        rung1 = diagram.rungs[1]
        self.assertEqual(rung1.elements[0].contact_type, ContactType.FALLING)
        self.assertEqual(rung1.elements[0].tag, "%I1.2")
        self.assertEqual(rung1.elements[1].coil_type, CoilType.RESET)

        rung2 = diagram.rungs[2]
        self.assertEqual(rung2.elements[0].type, "contact")
        self.assertEqual(rung2.elements[0].tag, "%I2.1")
        self.assertIn("< 25mm", rung2.elements[0].label)
        self.assertEqual(rung2.elements[1].tag, "%Q0.1")

    def test_reverse_transpile_standalone_statements(self):
        kbas = "\n".join([
            "motor A forward 30",
            "wait 1",
            "stop motor A",
        ])

        diagram = kinexbasic_to_ld(kbas, title="Linear Program")
        self.assertEqual(len(diagram.rungs), 2)

        # Rung 0: Run Motor A
        rung0 = diagram.rungs[0]
        self.assertEqual(rung0.elements[0].type, "contact")
        self.assertEqual(rung0.elements[0].tag, "%AlwaysTrue")
        self.assertEqual(rung0.elements[1].type, "coil")
        self.assertEqual(rung0.elements[1].tag, "%Q0.0")
        self.assertEqual(rung0.elements[1].coil_type, CoilType.NORMAL)

        # Rung 1: Stop Motor A (Reset)
        rung1 = diagram.rungs[1]
        self.assertEqual(rung1.elements[0].type, "contact")
        self.assertEqual(rung1.elements[0].tag, "%AlwaysTrue")
        self.assertEqual(rung1.elements[1].type, "coil")
        self.assertEqual(rung1.elements[1].tag, "%Q0.0")
        self.assertEqual(rung1.elements[1].coil_type, CoilType.RESET)


if __name__ == "__main__":
    unittest.main()
