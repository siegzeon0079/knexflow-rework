"""Unit tests for IEC 61131-3 Ladder Diagram (LD) Core Graph Model & Evaluator."""

from __future__ import annotations

import json
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "python"))

from knexflow_library.ld_model import (
    BlockType,
    Coil,
    CoilType,
    Contact,
    ContactType,
    FunctionBlock,
    LadderDiagram,
    ParallelBranch,
    Rung,
    create_3wire_motor_starter,
    create_timer_delayed_start,
    create_conveyor_counter,
    create_sorting_cell_interlock,
    create_two_hand_safety,
    evaluate_scan_cycle,
)


class TestLadderDiagramModel(unittest.TestCase):
    def test_diagram_creation_and_validation(self) -> None:
        diagram = LadderDiagram(title="Test Diagram")
        rung = diagram.add_rung("Simple Rung")
        rung.add_element(Contact(tag="%I1.1", contact_type=ContactType.NO, label="PB1"))
        rung.add_element(Coil(tag="%Q0.0", coil_type=CoilType.NORMAL, label="MotorA"))

        self.assertEqual(len(diagram.rungs), 1)
        self.assertEqual(len(diagram.rungs[0].elements), 2)

        val = diagram.validate()
        self.assertTrue(val["valid"])
        self.assertEqual(len(val["errors"]), 0)

    def test_contacts_no_and_nc(self) -> None:
        diagram = LadderDiagram()
        r0 = diagram.add_rung("NO test")
        r0.add_element(Contact(tag="PB_NO", contact_type=ContactType.NO))
        r0.add_element(Coil(tag="MotorA", coil_type=CoilType.NORMAL))

        r1 = diagram.add_rung("NC test")
        r1.add_element(Contact(tag="PB_NC", contact_type=ContactType.NC))
        r1.add_element(Coil(tag="MotorB", coil_type=CoilType.NORMAL))

        # Case 1: both inputs False
        res = evaluate_scan_cycle(diagram, {"PB_NO": False, "PB_NC": False})
        self.assertFalse(res["state"]["MotorA"])
        self.assertTrue(res["state"]["MotorB"])

        # Case 2: both inputs True
        res = evaluate_scan_cycle(diagram, {"PB_NO": True, "PB_NC": True})
        self.assertTrue(res["state"]["MotorA"])
        self.assertFalse(res["state"]["MotorB"])

    def test_negated_coil(self) -> None:
        diagram = LadderDiagram()
        rung = diagram.add_rung("Negated Coil")
        rung.add_element(Contact(tag="Switch", contact_type=ContactType.NO))
        rung.add_element(Coil(tag="Indicator", coil_type=CoilType.NEGATED))

        res = evaluate_scan_cycle(diagram, {"Switch": False})
        self.assertTrue(res["state"]["Indicator"])

        res = evaluate_scan_cycle(diagram, {"Switch": True})
        self.assertFalse(res["state"]["Indicator"])

    def test_3wire_motor_start_stop_seal_in(self) -> None:
        diagram = create_3wire_motor_starter(
            start_tag="StartPB",
            stop_tag="StopPB",
            motor_tag="MotorA",
        )

        # 1. Idle (Start=0, Stop=0)
        state = {"StartPB": False, "StopPB": False, "MotorA": False}
        res = evaluate_scan_cycle(diagram, state)
        self.assertFalse(res["state"]["MotorA"])

        # 2. Press Start (Start=1, Stop=0)
        state = dict(res["state"])
        state["StartPB"] = True
        res = evaluate_scan_cycle(diagram, state)
        self.assertTrue(res["state"]["MotorA"], "Motor must energize when Start is pressed")

        # 3. Release Start (Start=0, Stop=0) -> Seal-In Latch
        state = dict(res["state"])
        state["StartPB"] = False
        res = evaluate_scan_cycle(diagram, state)
        self.assertTrue(res["state"]["MotorA"], "Motor must remain sealed-in")

        # 4. Press Stop (Stop=1 -> NC contact breaks power)
        state = dict(res["state"])
        state["StopPB"] = True
        res = evaluate_scan_cycle(diagram, state)
        self.assertFalse(res["state"]["MotorA"], "Motor must de-energize when Stop is pressed")

        # 5. Release Stop (Start=0, Stop=0) -> Remains stopped
        state = dict(res["state"])
        state["StopPB"] = False
        res = evaluate_scan_cycle(diagram, state)
        self.assertFalse(res["state"]["MotorA"])

    def test_set_and_reset_coils(self) -> None:
        diagram = LadderDiagram()
        r0 = diagram.add_rung("Latch")
        r0.add_element(Contact(tag="SetCmd", contact_type=ContactType.NO))
        r0.add_element(Coil(tag="MemoryBit", coil_type=CoilType.SET))

        r1 = diagram.add_rung("Unlatch")
        r1.add_element(Contact(tag="ResetCmd", contact_type=ContactType.NO))
        r1.add_element(Coil(tag="MemoryBit", coil_type=CoilType.RESET))

        # Initial
        res = evaluate_scan_cycle(diagram, {"SetCmd": False, "ResetCmd": False, "MemoryBit": False})
        self.assertFalse(res["state"]["MemoryBit"])

        # Set
        res = evaluate_scan_cycle(diagram, {"SetCmd": True, "ResetCmd": False, "MemoryBit": False})
        self.assertTrue(res["state"]["MemoryBit"])

        # Drop Set -> Stays True
        res = evaluate_scan_cycle(diagram, {"SetCmd": False, "ResetCmd": False, "MemoryBit": True})
        self.assertTrue(res["state"]["MemoryBit"])

        # Reset
        res = evaluate_scan_cycle(diagram, {"SetCmd": False, "ResetCmd": True, "MemoryBit": True})
        self.assertFalse(res["state"]["MemoryBit"])

    def test_edge_detection_contacts(self) -> None:
        diagram = LadderDiagram()
        r0 = diagram.add_rung("Rising edge")
        r0.add_element(Contact(tag="PB", contact_type=ContactType.RISING))
        r0.add_element(Coil(tag="PulseUp", coil_type=CoilType.NORMAL))

        r1 = diagram.add_rung("Falling edge")
        r1.add_element(Contact(tag="PB", contact_type=ContactType.FALLING))
        r1.add_element(Coil(tag="PulseDown", coil_type=CoilType.NORMAL))

        # 1. Low
        res = evaluate_scan_cycle(diagram, {"PB": False}, previous_state={"PB": False})
        self.assertFalse(res["state"]["PulseUp"])
        self.assertFalse(res["state"]["PulseDown"])

        # 2. 0 -> 1 (Rising edge)
        res = evaluate_scan_cycle(diagram, {"PB": True}, previous_state={"PB": False})
        self.assertTrue(res["state"]["PulseUp"])
        self.assertFalse(res["state"]["PulseDown"])

        # 3. 1 -> 1 (Steady high)
        res = evaluate_scan_cycle(diagram, {"PB": True}, previous_state={"PB": True})
        self.assertFalse(res["state"]["PulseUp"])
        self.assertFalse(res["state"]["PulseDown"])

        # 4. 1 -> 0 (Falling edge)
        res = evaluate_scan_cycle(diagram, {"PB": False}, previous_state={"PB": True})
        self.assertFalse(res["state"]["PulseUp"])
        self.assertTrue(res["state"]["PulseDown"])

    def test_ton_timer(self) -> None:
        diagram = create_timer_delayed_start(
            start_tag="Enable",
            timer_tag="T1",
            delay_ms=100,
            motor_tag="MotorA",
        )

        # 1. Delta 50 ms -> ET=50 < 100 -> Q=False
        res = evaluate_scan_cycle(diagram, {"Enable": True}, delta_time_ms=50)
        self.assertEqual(res["state"]["T1.ET"], 50)
        self.assertFalse(res["state"]["T1.Q"])
        self.assertFalse(res["state"]["MotorA"])

        # 2. Delta 50 ms -> ET=100 >= 100 -> Q=True, Motor=True
        res = evaluate_scan_cycle(diagram, res["state"], delta_time_ms=50, previous_state=res["state"])
        self.assertEqual(res["state"]["T1.ET"], 100)
        self.assertTrue(res["state"]["T1.Q"])
        self.assertTrue(res["state"]["MotorA"])

        # 3. Drop Enable -> Resets ET to 0 and Q to False
        res = evaluate_scan_cycle(diagram, {"Enable": False}, delta_time_ms=20, previous_state=res["state"])
        self.assertEqual(res["state"]["T1.ET"], 0)
        self.assertFalse(res["state"]["T1.Q"])
        self.assertFalse(res["state"]["MotorA"])

    def test_ctu_counter(self) -> None:
        diagram = LadderDiagram()
        rung = diagram.add_rung("Count Parts")
        rung.add_element(Contact(tag="PartSensor", contact_type=ContactType.NO))
        rung.add_element(
            FunctionBlock(
                tag="C1",
                block_type=BlockType.CTU,
                parameters={"PV": 2, "resetTag": "ResetPB"},
            )
        )
        rung.add_element(Coil(tag="FullBatch", coil_type=CoilType.NORMAL))

        # Pulse 1: 0 -> 1 -> CV=1
        res = evaluate_scan_cycle(diagram, {"PartSensor": True, "ResetPB": False})
        self.assertEqual(res["state"]["C1.CV"], 1)
        self.assertFalse(res["state"]["FullBatch"])

        # Release: 1 -> 0
        res = evaluate_scan_cycle(diagram, {"PartSensor": False, "ResetPB": False}, previous_state=res["state"])

        # Pulse 2: 0 -> 1 -> CV=2 >= PV -> Q=True!
        res = evaluate_scan_cycle(diagram, {"PartSensor": True, "ResetPB": False}, previous_state=res["state"])
        self.assertEqual(res["state"]["C1.CV"], 2)
        self.assertTrue(res["state"]["C1.Q"])
        self.assertTrue(res["state"]["FullBatch"])

    def test_cmp_block(self) -> None:
        diagram = LadderDiagram()
        rung = diagram.add_rung("CMP")
        rung.add_element(
            FunctionBlock(
                tag="CMP1",
                block_type=BlockType.CMP,
                parameters={"op": "<", "in1": "%I1", "in2": 150},
            )
        )
        rung.add_element(Coil(tag="Alarm", coil_type=CoilType.NORMAL))

        res = evaluate_scan_cycle(diagram, {"%I1": 200})
        self.assertFalse(res["state"]["Alarm"])

        res = evaluate_scan_cycle(diagram, {"%I1": 100})
        self.assertTrue(res["state"]["Alarm"])

    def test_json_roundtrip_and_js_parity(self) -> None:
        starter = create_3wire_motor_starter()
        json_str = starter.to_json()
        data = json.loads(json_str)

        self.assertEqual(data["title"], "3-Wire Motor Starter")
        self.assertEqual(len(data["rungs"]), 1)
        self.assertEqual(len(data["rungs"][0]["elements"]), 3)
        self.assertEqual(data["rungs"][0]["elements"][0]["type"], "branch")

        reconstructed = LadderDiagram.from_json(json_str)
        self.assertEqual(len(reconstructed.rungs), 1)
        self.assertEqual(reconstructed.rungs[0].elements[2].tag, "%Q0.0")

    def test_conveyor_counter_preset(self) -> None:
        diagram = create_conveyor_counter(target_count=3)
        self.assertEqual(len(diagram.rungs), 3)

        state = {"%I1.1": False, "%I1.2": False, "%Q0.1": False}
        res = evaluate_scan_cycle(diagram, state)
        self.assertFalse(res["state"]["%Q0.1"])

        for _ in range(3):
            state = {**res["state"], "%I1.1": True}
            res = evaluate_scan_cycle(diagram, state)
            state = {**res["state"], "%I1.1": False}
            res = evaluate_scan_cycle(diagram, state)

        self.assertTrue(res["state"]["%Q0.1"])

        state = {**res["state"], "%I1.2": True}
        res = evaluate_scan_cycle(diagram, state)
        self.assertFalse(res["state"]["%Q0.1"])

    def test_sorting_cell_interlock_preset(self) -> None:
        diagram = create_sorting_cell_interlock()
        self.assertEqual(len(diagram.rungs), 2)

        state = {"%I1.1": True, "%I1.2": False, "%I1.3": False, "%I2.1": False, "%Q0.0": False, "%Q0.2": False}
        res = evaluate_scan_cycle(diagram, state)
        self.assertTrue(res["state"]["%Q0.0"])

        state = {**res["state"], "%I1.1": False}
        res = evaluate_scan_cycle(diagram, state)
        self.assertTrue(res["state"]["%Q0.0"])

        state = {**res["state"], "%I2.1": True}
        res = evaluate_scan_cycle(diagram, state)
        self.assertTrue(res["state"]["%Q0.2"])

        state = {**res["state"], "%I1.3": True}
        res = evaluate_scan_cycle(diagram, state)
        self.assertFalse(res["state"]["%Q0.0"])
        self.assertFalse(res["state"]["%Q0.2"])

    def test_two_hand_safety_preset(self) -> None:
        diagram = create_two_hand_safety()
        self.assertEqual(len(diagram.rungs), 1)

        state = {"%I1.1": True, "%I1.2": True, "%Q0.0": False}
        res = evaluate_scan_cycle(diagram, state)
        self.assertTrue(res["state"]["%Q0.0"])

        state = {**res["state"], "%I1.1": False}
        res = evaluate_scan_cycle(diagram, state)
        self.assertFalse(res["state"]["%Q0.0"])


if __name__ == "__main__":
    unittest.main()
