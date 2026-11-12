"""Unit tests for the PyTello-style KnexBox controller class."""

import json
import sys
import unittest
from datetime import datetime
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "python"))

import knexflow_library as library
from knexflow_library import KnexBox


class KnexBoxTests(unittest.TestCase):
    def test_fluent_motor_and_wait_commands(self):
        box = KnexBox("Fluent Run")
        box.motor("A", speed=50, direction="forward")
        box.wait(1.5)
        box.moto("B", speed=30, direction="reverse")
        box.stop_all()

        xml = box.to_xml()
        self.assertIn('<block type="knex_motor_run">', xml)
        self.assertIn('<field name="MOTOR">A</field>', xml)
        self.assertIn('<field name="DIRECTION">fwd</field>', xml)
        self.assertIn('<field name="SPEED">50</field>', xml)
        self.assertIn('<field name="MOTOR">B</field>', xml)
        self.assertIn('<field name="DIRECTION">rev</field>', xml)

        compiled = box.compile(compiled_at=datetime(2026, 11, 4, 12, 0, 0))
        self.assertIsInstance(compiled, library.CompiledProgram)
        self.assertEqual(compiled.metadata["motorPorts"], ["A", "B"])

    def test_negative_speed_inverts_direction(self):
        box = KnexBox("Negative Speed")
        box.motor("A", speed=-40, direction="forward")
        xml = box.to_xml()
        self.assertIn('<field name="DIRECTION">rev</field>', xml)
        self.assertIn('<field name="SPEED">40</field>', xml)

        box.clear()
        box.motor("A", speed=-40, direction="reverse")
        xml2 = box.to_xml()
        self.assertIn('<field name="DIRECTION">fwd</field>', xml2)
        self.assertIn('<field name="SPEED">40</field>', xml2)

    def test_motor_rotations_parameter(self):
        box = KnexBox("Rotations")
        box.motor("A", speed=60, direction="forward", rotations=2.5)
        xml = box.to_xml()
        self.assertIn('<block type="knex_motor_rotations">', xml)
        self.assertIn('<field name="ROTATIONS">2.5</field>', xml)

        compiled = box.compile()
        self.assertEqual(compiled.metadata["motorPorts"], ["A"])

    def test_motor_pair_and_outputs(self):
        box = KnexBox("Pair and Outputs")
        box.output(channel=0, value="red")
        box.motor_pair("A", "D", speed1=50, speed2=50, direction1="forward", direction2="reverse")
        box.wait(2.0)
        box.stop_all()

        compiled = box.compile()
        self.assertEqual(compiled.metadata["motorPorts"], ["A", "D"])
        self.assertEqual(compiled.metadata["outputChannels"], [0])

    def test_sensor_led_and_gain_configuration(self):
        box = KnexBox("Sensors")
        box.led(port=1, on=True)
        box.gain(port=1, gain=2)
        box.wait(1.0)

        compiled = box.compile()
        self.assertEqual(compiled.metadata["sensorPorts"], [1])
        self.assertEqual(
            compiled.metadata["sensorRequirements"],
            [{"port": 1, "sensorId": 2, "type": "colour-light", "units": None}],
        )
        self.assertEqual(compiled.control_program[32], 2)
        self.assertEqual(compiled.control_program[56], 0x82)

    def test_repeat_context_manager(self):
        box = KnexBox("Repeat")
        with box.repeat(3):
            box.motor("A", 40)
            box.wait(1.0)

        xml = box.to_xml()
        self.assertIn('<block type="knex_repeat">', xml)
        self.assertIn('<field name="TIMES">3</field>', xml)
        self.assertIn('<statement name="DO">', xml)

        compiled = box.compile()
        self.assertEqual(compiled.metadata["motorPorts"], ["A"])

    def test_exact_match_against_official_fixture(self):
        fixture_dir = Path(__file__).resolve().parents[1] / "fixtures" / "compiler"
        official_data = json.loads((fixture_dir / "sensor-config-led-on-gain-0-port-1.official.json").read_text(encoding="utf-8"))
        official = library.CompiledProgram.from_manifest(official_data)

        # Build identically using KnexBox
        box = KnexBox("sensor-config-led-on-gain-0-port-1")
        box.led(port=1, on=True)
        box.gain(port=1, gain=0)
        box.wait(1.0)

        compiled = box.compile(compiled_at=datetime(2026, 11, 4, 12, 0, 0))
        self.assertEqual(compiled.control_program_length, official.control_program_length)
        self.assertEqual(compiled.control_program[136:compiled.control_program_length], official.control_program[136:official.control_program_length])
        self.assertEqual(compiled.control_program[:65], official.control_program[:65])

    def test_display_commands(self):
        box = KnexBox("Display Demo")
        box.display_clear()
        box.display_text(line=0, text="Hello K'NEX")
        box.display_text(line=2, text="Line 2")
        box.wait(1.0)

        xml = box.to_xml()
        self.assertIn('<block type="knex_display_clear">', xml)
        self.assertIn('<block type="knex_display_text">', xml)
        self.assertIn('<field name="LINE">0</field>', xml)
        self.assertIn('<field name="TEXT">Hello K\'NEX</field>', xml)

        compiled = box.compile()
        self.assertIsInstance(compiled, library.CompiledProgram)

    def test_exact_match_against_display_fixture(self):
        fixture_dir = Path(__file__).resolve().parents[1] / "fixtures" / "compiler"
        official_data = json.loads(
            (fixture_dir / "display-text-line-0-hello.official.json").read_text(
                encoding="utf-8"
            )
        )
        official = library.CompiledProgram.from_manifest(official_data)

        box = KnexBox("display-text-line-0-hello")
        box.display_text(line=0, text="Hello K'NEX")
        box.wait(2.0)

        compiled = box.compile(compiled_at=datetime(2026, 11, 4, 12, 0, 0))
        self.assertEqual(compiled.control_program_length, official.control_program_length)
        self.assertEqual(
            compiled.control_program[136 : compiled.control_program_length],
            official.control_program[136 : official.control_program_length],
        )

    def test_ascii_animation_methods(self):
        box = KnexBox("Animation Demo")
        box.display_clear()
        box.animate_text(1, ["Frame 1", "Frame 2"], frame_duration=0.2)
        box.play_ascii_animation(2, "blink", frame_duration=0.15)

        xml = box.to_xml()
        self.assertIn("Frame 1", xml)
        self.assertIn("Frame 2", xml)
        self.assertIn("(  -   -  )", xml)

        # Invalid line error
        with self.assertRaisesRegex(ValueError, "LCD line must be 0, 1, 2, or 3"):
            box.animate_text(4, ["Bad"])

        # Unknown animation preset error
        with self.assertRaisesRegex(ValueError, "Unknown ASCII animation 'flying_dragon'"):
            box.play_ascii_animation(1, "flying_dragon")

        # Must compile cleanly to PIC bytecode
        compiled = box.compile()
        self.assertIsInstance(compiled, library.CompiledProgram)
        self.assertGreater(compiled.control_program_length, 0)

    def test_while_loop_context_manager(self):
        box = KnexBox("While Loop")
        box.assign("count", 3)
        with box.while_loop("count > 0", max_iterations=3):
            box.motor("A", speed=50)
            box.wait(1)
            box.assign("count", "count - 1")

        xml = box.to_xml()
        self.assertIn('<block type="knex_variable_set">', xml)
        self.assertIn('<block type="knex_while">', xml)
        self.assertIn('<field name="CONDITION">count &gt; 0</field>', xml)
        self.assertIn('<field name="MAX_ITERATIONS">3</field>', xml)

        compiled = box.compile()
        self.assertIsInstance(compiled, library.CompiledProgram)
        self.assertEqual(compiled.metadata["motorPorts"], ["A"])

    def test_exact_match_against_while_fixtures(self):
        fixture_dir = Path(__file__).resolve().parents[1] / "fixtures" / "compiler"

        # 1. while-distance-wait
        distance_data = json.loads(
            (fixture_dir / "while-distance-wait.official.json").read_text(
                encoding="utf-8"
            )
        )
        official_dist = library.CompiledProgram.from_manifest(distance_data)
        box_dist = KnexBox("while-distance-wait")
        with box_dist.while_loop("distance(1) > 100", max_iterations=2):
            box_dist.wait(1)

        compiled_dist = box_dist.compile(compiled_at=datetime(2026, 11, 4, 12, 0, 0))
        self.assertEqual(
            compiled_dist.control_program_length, official_dist.control_program_length
        )
        self.assertEqual(
            compiled_dist.control_program[136 : compiled_dist.control_program_length],
            official_dist.control_program[136 : official_dist.control_program_length],
        )

        # 2. while-variable-count-wait
        var_data = json.loads(
            (fixture_dir / "while-variable-count-wait.official.json").read_text(
                encoding="utf-8"
            )
        )
        official_var = library.CompiledProgram.from_manifest(var_data)
        box_var = KnexBox("while-variable-count-wait")
        box_var.assign("count", 3)
        with box_var.while_loop("count > 0", max_iterations=3):
            box_var.assign("count", "count - 1")
            box_var.wait(1)

        compiled_var = box_var.compile(compiled_at=datetime(2026, 11, 4, 12, 0, 0))
        self.assertEqual(
            compiled_var.control_program_length, official_var.control_program_length
        )
        self.assertEqual(
            compiled_var.control_program[136 : compiled_var.control_program_length],
            official_var.control_program[136 : official_var.control_program_length],
        )

    def test_procedure_definition_and_call(self):
        box = KnexBox("Procedure Demo")
        box.call("blink", times=2)
        box.wait(1)
        with box.procedure("blink"):
            box.output(0, "green")
            box.wait(0.5)

        xml = box.to_xml()
        self.assertIn('<block type="knex_procedure_call">', xml)
        self.assertIn('<field name="NAME">blink</field>', xml)
        self.assertIn('<field name="TIMES">2</field>', xml)
        self.assertIn('<block type="knex_procedure_def">', xml)

        compiled = box.compile()
        self.assertIsInstance(compiled, library.CompiledProgram)
        self.assertEqual(compiled.metadata["outputChannels"], [0])

    def test_exact_match_against_procedure_fixtures(self):
        fixture_dir = Path(__file__).resolve().parents[1] / "fixtures" / "compiler"

        # 1. procedure-call-wait
        data1 = json.loads((fixture_dir / "procedure-call-wait.official.json").read_text(encoding="utf-8"))
        off1 = library.CompiledProgram.from_manifest(data1)
        box1 = KnexBox("procedure-call-wait")
        box1.call("blink", times=1)
        box1.wait(1)
        with box1.procedure("blink"):
            box1.wait(2)
        comp1 = box1.compile(compiled_at=datetime(2026, 11, 4, 12, 0, 0))
        self.assertEqual(comp1.control_program_length, off1.control_program_length)
        self.assertEqual(
            comp1.control_program[136 : comp1.control_program_length],
            off1.control_program[136 : off1.control_program_length],
        )

        # 2. procedure-motor-run
        data2 = json.loads((fixture_dir / "procedure-motor-run.official.json").read_text(encoding="utf-8"))
        off2 = library.CompiledProgram.from_manifest(data2)
        box2 = KnexBox("procedure-motor-run")
        box2.call("drive", times=1)
        box2.stop_all()
        with box2.procedure("drive"):
            box2.motor("A", speed=50, direction="forward")
            box2.wait(1)
        comp2 = box2.compile(compiled_at=datetime(2026, 11, 4, 12, 0, 0))
        self.assertEqual(comp2.control_program_length, off2.control_program_length)
        self.assertEqual(
            comp2.control_program[136 : comp2.control_program_length],
            off2.control_program[136 : off2.control_program_length],
        )
        self.assertEqual(comp2.metadata["motorPorts"], ["A"])

    def test_validation_errors(self):
        box = KnexBox("Invalid")
        with self.assertRaisesRegex(ValueError, "Motor port"):
            box.motor("X", 50)
        with self.assertRaisesRegex(ValueError, "Direction"):
            box.motor("A", 50, direction="sideways")
        with self.assertRaisesRegex(ValueError, "Sensor port"):
            box.led(port=7)
        with self.assertRaisesRegex(ValueError, "Sensor gain"):
            box.gain(port=1, gain=5)
        with self.assertRaisesRegex(ValueError, "Output channel"):
            box.output(channel=2)
        with self.assertRaisesRegex(ValueError, "LCD line"):
            box.display_text(line=4, text="Bad")
        with self.assertRaisesRegex(ValueError, "LCD text"):
            box.display_text(line=0, text="a" * 121)
        with self.assertRaisesRegex(ValueError, "While max iterations"):
            box.while_loop("count > 0", max_iterations=0)
        with self.assertRaisesRegex(ValueError, "While max iterations"):
            box.while_loop("count > 0", max_iterations=101)
        with self.assertRaisesRegex(ValueError, "While condition"):
            box.while_loop("   ", max_iterations=5)
        with self.assertRaisesRegex(ValueError, "Procedure names"):
            box.call("123bad")
        with self.assertRaisesRegex(ValueError, "Procedure names"):
            with box.procedure("123bad"):
                box.wait(1)
        with self.assertRaisesRegex(ValueError, "Procedure call count"):
            box.call("blink", times=0)
        with self.assertRaisesRegex(ValueError, "Procedure call count"):
            box.call("blink", times=101)
        with self.assertRaisesRegex(ValueError, "needs at least one command"):
            with box.procedure("empty"):
                pass


    def test_loop_forever_compilation(self):
        box = KnexBox("Infinite Loop")
        with box.loop_forever():
            box.motor("A", speed=30)
            box.wait(1.0)
            box.motor("A", speed=-30)
            box.wait(1.0)

        xml = box.to_xml()
        self.assertIn('<block type="knex_loop_forever">', xml)
        self.assertIn('<block type="knex_motor_run">', xml)

        compiled = box.compile()
        self.assertIsInstance(compiled, library.CompiledProgram)
        self.assertIn("motors a", compiled.disassemble().lower())
        self.assertIn("-> goto 0x008b", compiled.disassemble().lower())

    def test_reactive_sensor_branches_and_loop_break(self):
        box = KnexBox("Reactive Avoidance")
        with box.loop_forever():
            box.motor_pair("A", "B", 30, 30)
            with box.if_distance(port=2, op="<", threshold_mm=200):
                box.display_text(1, "OBSTACLE!")
                box.motor_pair("A", "B", -30, -30, rotations=1.2)
            with box.if_button(port=1, pressed=True):
                box.stop_all()
                box.break_loop()

        compiled = box.compile()
        disasm = compiled.disassemble()
        self.assertIn("sensor(2) < 200", disasm)
        self.assertIn("button(1) == 1", disasm)
        self.assertIn("DECISION", disasm)
        self.assertEqual(compiled.metadata["motorPorts"], ["A", "B"])
        self.assertEqual(compiled.metadata["sensorPorts"], [1, 2])

    def test_if_else_branching(self):
        box = KnexBox("If Else Test")
        with box.if_distance(port=2, op="<", threshold_mm=150):
            box.output(0, "red")
        with box.else_branch():
            box.output(0, "green")

        compiled = box.compile()
        disasm = compiled.disassemble()
        self.assertIn("if sensor(2) < 150", disasm)
        self.assertIn("ch0=red", disasm)
        self.assertIn("ch0=green", disasm)
        self.assertEqual(compiled.metadata["outputChannels"], [0])

    def test_loop_break_outside_loop_raises(self):
        box = KnexBox("Bad Break")
        box.break_loop()
        with self.assertRaises(ValueError):
            box.compile()

    def test_else_branch_without_if_raises(self):
        box = KnexBox("Bad Else")
        with self.assertRaisesRegex(ValueError, "preceded by an if block"):
            with box.else_branch():
                box.wait(1)

    def test_multi_thread_compilation(self):
        box = KnexBox("DualThread Robot")
        # Main thread: Drive motors
        box.motor("A", speed=30, direction="forward", rotations=2.0)
        box.motor("B", speed=30, direction="forward", rotations=2.0)
        box.stop()

        # Background thread: Blink TriLED
        with box.thread("lights"):
            box.output(0, "red")
            box.wait(0.5)
            box.output(0, "green")
            box.wait(0.5)

        compiled = box.compile()
        disasm = compiled.disassemble()
        self.assertIn("Threads:     2 active", disasm)
        self.assertIn("THREAD_0_ENTRY:", disasm)
        self.assertIn("THREAD_1_ENTRY:", disasm)
        self.assertEqual(compiled.metadata["motorPorts"], ["A", "B"])
        self.assertEqual(compiled.metadata["outputChannels"], [0])

        # Header entry point inspection
        data = compiled.control_program
        entry_t0 = int.from_bytes(data[0:2], "big")
        entry_t1 = int.from_bytes(data[2:4], "big")
        entry_t2 = int.from_bytes(data[4:6], "big")
        self.assertEqual(entry_t0, 136)
        self.assertGreater(entry_t1, 136)
        self.assertEqual(entry_t2, 0)

    def test_multi_thread_with_continuous_loops_and_stop_all(self):
        box = KnexBox("MultiThread Loops")
        # Thread 0: Continuous obstacle roamer
        with box.loop_forever():
            box.motor_pair("A", "B", 35, 35)
            with box.if_distance(port=2, op="<=", threshold_mm=200):
                box.motor_pair("A", "B", -30, -30, rotations=1.0)
            with box.if_button(port=1, pressed=True):
                box.stop_all_threads()

        # Thread 1: Blinking light heartbeat
        with box.thread("blinker"):
            with box.loop_forever():
                box.output(0, "red")
                box.wait(0.2)
                box.output(0, "off")
                box.wait(0.2)

        # Thread 2: Periodic chime tone
        with box.thread("beeper"):
            with box.loop_forever():
                box.wait(1.5)
                box.tone(880.0, 0.1)

        compiled = box.compile(hardware_sound=library.is_audio_compiler_available())
        disasm = compiled.disassemble()
        self.assertIn("Threads:     3 active", disasm)
        self.assertIn("THREAD_0_ENTRY:", disasm)
        self.assertIn("THREAD_1_ENTRY:", disasm)
        self.assertIn("THREAD_2_ENTRY:", disasm)
        self.assertIn("STOP_ALL_THREADS", disasm)
        self.assertEqual(compiled.metadata["motorPorts"], ["A", "B"])
        self.assertEqual(compiled.metadata["outputChannels"], [0])
        self.assertEqual(compiled.metadata["sensorPorts"], [1, 2])

    def test_multi_thread_shared_procedures(self):
        box = KnexBox("Thread Procedures")
        # Procedure defined once
        with box.procedure("flash"):
            box.output(0, "red")
            box.wait(0.1)
            box.output(0, "off")

        # Main thread calls procedure
        box.call("flash", times=2)
        box.wait(1.0)

        # Background thread also calls procedure
        with box.thread("flasher"):
            box.wait(0.5)
            box.call("flash", times=1)

        compiled = box.compile()
        disasm = compiled.disassemble()
        self.assertIn("Threads:     2 active", disasm)
        self.assertIn("PROCEDURE_START", disasm)
        self.assertIn("GOSUB", disasm)
        self.assertIn("RETURN", disasm)

    def test_multi_thread_validation(self):
        # 1. Empty thread raises ValueError
        box1 = KnexBox("Empty Thread")
        with self.assertRaisesRegex(ValueError, "needs at least one command"):
            with box1.thread("empty"):
                pass

        # 2. Invalid thread name raises ValueError
        box2 = KnexBox("Bad Name")
        with self.assertRaisesRegex(ValueError, "Thread names"):
            with box2.thread("123bad"):
                box2.wait(1)

        # 3. Exceeding 16 threads raises ValueError
        box3 = KnexBox("Too Many Threads")
        box3.wait(1)
        for i in range(16):
            with box3.thread(f"t_{i}"):
                box3.wait(1)
        with self.assertRaisesRegex(ValueError, "supports at most 16 threads"):
            box3.compile()

    def test_variable_assignment_and_arithmetic(self):
        box = KnexBox("Variable Counter")
        box.set_var("count", 0)
        box.inc_var("count", 1)
        box.dec_var("count", 1)
        box.set_var("result", "count * 2 + 5")
        box.wait(1)

        xml = box.to_xml()
        self.assertIn('<block type="knex_variable_set">', xml)
        self.assertIn('<field name="NAME">count</field>', xml)
        self.assertIn('<field name="VALUE">count + 1</field>', xml)
        self.assertIn('<field name="VALUE">count - 1</field>', xml)
        self.assertIn('<field name="NAME">result</field>', xml)

        compiled = box.compile()
        disasm = compiled.disassemble()
        self.assertIn("MAKE", disasm)
        self.assertIn("var5 = 0", disasm)
        self.assertIn("var5 = var5 + 1", disasm)
        self.assertIn("var5 = var5 - 1", disasm)
        self.assertIn("var6 = (var5 * 2) + 5", disasm)

    def test_variable_conditional_branching(self):
        box = KnexBox("Variable Branching")
        box.set_var("state", 0)
        with box.loop_forever():
            box.inc_var("state")
            with box.if_var("state", ">=", 3):
                box.display_text(1, "STATE 3+")
                box.break_loop()
            with box.else_branch():
                box.display_text(1, "STATE LOW")

        compiled = box.compile()
        disasm = compiled.disassemble()
        self.assertIn("MAKE", disasm)
        self.assertIn("var5 = 0", disasm)
        self.assertIn("var5 = var5 + 1", disasm)
        self.assertIn("DECISION", disasm)
        self.assertIn("if var5 >= 3", disasm)
        self.assertIn("STATE 3+", disasm)
        self.assertIn("STATE LOW", disasm)

    def test_sensor_math_expressions(self):
        box = KnexBox("Sensor Math")
        box.set_var("reading", "distance(2)")
        box.set_var("offset", "distance(2) - 50")
        box.set_var("sw", "button(1)")
        box.wait(0.5)

        compiled = box.compile()
        disasm = compiled.disassemble()
        self.assertIn("sensor(2)", disasm)
        self.assertIn("sensor(2) - 50", disasm)
        self.assertIn("button(1)", disasm)
        self.assertEqual(compiled.metadata["sensorPorts"], [1, 2])

    def test_multi_thread_variable_state_machine(self):
        box = KnexBox("Shared State Machine")
        box.set_var("status", 0)

        # Thread 0: increment status every loop
        with box.loop_forever():
            box.inc_var("status")
            box.wait(1.0)

        # Thread 1: alarm when status reaches threshold
        with box.thread("monitor"):
            with box.loop_forever():
                with box.if_var("status", ">=", 5):
                    box.beep(880, 0.2)
                    box.set_var("status", 0)
                box.wait(0.2)

        compiled = box.compile()
        disasm = compiled.disassemble()
        self.assertIn("Threads:     2 active", disasm)
        self.assertIn("var5 = 0", disasm)
        self.assertIn("var5 = var5 + 1", disasm)
        self.assertIn("if var5 >= 5", disasm)

    def test_variable_validation(self):
        box = KnexBox("Var Validation")

        # Invalid variable names
        with self.assertRaisesRegex(ValueError, "Variable name"):
            box.set_var("123bad", 1)
        with self.assertRaisesRegex(ValueError, "Variable name"):
            box.inc_var("my-var")
        with self.assertRaisesRegex(ValueError, "Variable name"):
            box.if_var("bad name with spaces", "==", 0)

        # Invalid operator
        with self.assertRaisesRegex(ValueError, "Comparison operator"):
            box.if_var("count", "invalid_op", 0)

        # Unknown variable in expression during compile
        box_bad = KnexBox("Undefined Var")
        box_bad.set_var("x", "unknown_var + 1")
        with self.assertRaisesRegex(ValueError, "supports numeric literals and arithmetic only"):
            box_bad.compile()

        # Invalid sensor port in expression
        box_bad_port = KnexBox("Bad Port")
        box_bad_port.set_var("d", "distance(7)")
        with self.assertRaisesRegex(ValueError, "Sensor port 7 must be from 1 to 6"):
            box_bad_port.compile()

    def test_timer_and_elapsed_time(self):
        box = KnexBox("Non-blocking Timer")
        box.reset_timer("t0")
        box.set_var("delay", "elapsed_time() - t0")
        with box.loop_forever():
            with box.if_timer("t0", ">=", 2.5):
                box.beep(880, 0.1)
                box.reset_timer("t0")
            box.wait(0.1)

        compiled = box.compile()
        disasm = compiled.disassemble()
        self.assertIn("MAKE", disasm)
        self.assertIn("var5 = elapsed_time()", disasm)
        self.assertIn("var6 = elapsed_time() - var5", disasm)
        self.assertIn("DECISION", disasm)
        self.assertIn("if elapsed_time() - var5 >= 2.5", disasm)

    def test_random_generation(self):
        box = KnexBox("Random Wandering")
        box.set_random("rng")
        box.set_random("speed", min_val=20, max_val=50)
        with box.loop_forever():
            with box.if_random(prob=0.3):
                box.motor("A", speed=30, rotations=1)
            with box.else_branch():
                box.motor("B", speed=30, rotations=1)

        compiled = box.compile()
        disasm = compiled.disassemble()
        self.assertIn("MAKE", disasm)
        self.assertIn("var5 = random()", disasm)
        self.assertIn("var6 = 20 + (random() * 30)", disasm)
        self.assertIn("DECISION", disasm)
        self.assertIn("if random() < 0.3", disasm)

        # Validation: invalid probability
        box_bad_prob = KnexBox("Bad Prob")
        with self.assertRaisesRegex(ValueError, "Probability"):
            box_bad_prob.if_random(prob=1.5)

    def test_melody_dsl_and_rtttl_player(self):
        # 1. Parse melody DSL string
        melody_notes = library.parse_melody_string("C4:4 D4:4 E4:4 C4:2 | R:4 G4:4")
        self.assertEqual(len(melody_notes), 6)
        self.assertEqual(melody_notes[0], (261.63, 0.5, "C4"))
        self.assertEqual(melody_notes[3], (261.63, 1.0, "C4"))
        self.assertEqual(melody_notes[4][0], 0.0)  # Rest frequency
        self.assertEqual(melody_notes[4][2], "R")

        # 2. Parse RTTTL ringtone preset and custom string
        title, sw_notes = library.parse_rtttl("star_wars")
        self.assertEqual(title, "StarWars")
        self.assertGreater(len(sw_notes), 10)
        self.assertEqual(sw_notes[0][0], 0.0)  # Leading pause '32p'

        custom_rtttl = "ShortCue:d=4,o=5,b=120:8c,8e,8g,8c6"
        c_title, c_notes = library.parse_rtttl(custom_rtttl)
        self.assertEqual(c_title, "ShortCue")
        self.assertEqual(len(c_notes), 4)
        self.assertEqual(c_notes[0], (523.25, 0.25, "C5"))
        self.assertEqual(c_notes[3], (1046.5, 0.25, "C6"))

        # 3. KnexBox play_melody with rests
        box = KnexBox("MelodyTest")
        box.play_melody("C4:4 D4:4 R:4 E4:2")
        compiled = box.compile(hardware_sound=False)
        disasm = compiled.disassemble()
        self.assertIn("WAIT", disasm)  # Rests and tones become WAIT when hardware_sound is False

        # 4. KnexBox play_rtttl with hardware sounds
        box_hw = KnexBox("RtttlHwTest")
        box_hw.play_rtttl("fanfare")
        if library.is_audio_compiler_available():
            comp_hw = box_hw.compile(hardware_sound=True)
            self.assertGreater(len(comp_hw.sounds), 0)
            self.assertGreater(comp_hw.sound_length, 0)
            dis_hw = comp_hw.disassemble()
            self.assertIn("OUTPUT_SOUND", dis_hw)

    def test_all_rtttl_presets_parse_cleanly(self):
        expected_presets = [
            "star_wars", "imperial_march", "tetris", "mario", "pacman",
            "beethoven", "fanfare", "siren", "charge", "oiia_oiia",
            "lion_roar", "lion_fanfare", "zelda_secret", "megalovania",
            "pink_panther", "happy_birthday", "axel_f"
        ]
        for name in expected_presets:
            self.assertIn(name, library.RTTTL_PRESETS)
            title, notes = library.parse_rtttl(name)
            self.assertGreater(len(notes), 0, f"Preset '{name}' should parse into notes")
            self.assertTrue(all(isinstance(f, (int, float)) and isinstance(d, float) for f, d, _ in notes))

    def test_parameterized_procedures(self):
        box = KnexBox("ParamProcTest")

        # Define procedure with parameters 'speed' and 'wait_sec'
        with box.procedure("drive_and_pause", "speed", "wait_sec"):
            box.set_var("speed", "speed + 5")
            box.wait(0.5)

        # Call with keyword arguments
        box.call("drive_and_pause", speed=40, wait_sec=1.5)

        # Call with positional arguments
        box.call("drive_and_pause", 60, 2.0)

        # Call with repeat count and kwargs
        box.call("drive_and_pause", times=3, speed=80, wait_sec=0.2)

        compiled = box.compile()
        disasm = compiled.disassemble()
        self.assertIn("GOSUB", disasm)
        self.assertIn("MAKE", disasm)
        self.assertIn("var5 = 40", disasm)
        self.assertIn("var6 = 1.5", disasm)
        self.assertIn("var5 = 60", disasm)
        self.assertIn("var6 = 2", disasm)
        self.assertIn("var5 = 80", disasm)
        self.assertIn("var6 = 0.2", disasm)
        self.assertIn("var5 = var5 + 5", disasm)

        # Error cases
        box_err = KnexBox("ErrTest")
        with box_err.procedure("no_params"):
            box_err.wait(0.1)

        # Calling unparameterized procedure with positional arguments raises TypeError
        with self.assertRaisesRegex(TypeError, "positional parameters"):
            box_err.call("no_params", 123)

        # Calling with too many positional arguments raises TypeError
        with box_err.procedure("one_param", "p1"):
            box_err.wait(0.1)
        with self.assertRaisesRegex(TypeError, "at most 1 positional arguments"):
            box_err.call("one_param", 10, 20)

    def test_sequential_if_conditions_in_loop_no_null_jumps(self):
        """Verify that sequential if blocks inside loop_forever do not emit null 0x0000 jumps."""
        box = KnexBox("SequentialIfs")
        with box.loop_forever():
            box.display_text(0, "line 1")
            with box.if_button(port=1, pressed=True):
                box.display_text(1, "button pressed")
                box.wait(0.2)
            with box.if_distance(port=2, threshold_mm=150, comparison="<"):
                box.display_text(2, "obstacle close")
                box.wait(0.2)
            box.wait(0.1)

        compiled = box.compile()
        disasm = compiled.disassemble()
        self.assertNotIn("0x0000", disasm)
        self.assertNotIn("else 0x0000", disasm)

    def test_compiler_blockly_sound_and_text_parity(self):
        """Verify that XML with knex_play_sound, knex_stop_sound, and text DSL XML compiles cleanly."""
        xml = (
            '<xml xmlns="https://developers.google.com/blockly/xml">'
            '<block type="knex_start" x="30" y="30">'
            '<statement name="DO">'
            '<block type="knex_play_sound">'
            '<field name="SOUND_ID">0</field>'
            '<field name="ACTION">1</field>'
            '<field name="VOLUME">100</field>'
            '<next>'
            '<block type="knex_play_sound">'
            '<field name="SOUND_ID">1</field>'
            '<field name="ACTION">0</field>'
            '<field name="VOLUME">80</field>'
            '<next>'
            '<block type="knex_stop_sound">'
            '<next>'
            '<block type="knex_display_image">'
            '<field name="IMAGE_INDEX">3</field>'
            '<next>'
            '<block type="knex_stop_motors">'
            '<field name="MOTOR">all</field>'
            '</block>'
            '</next>'
            '</block>'
            '</next>'
            '</block>'
            '</next>'
            '</block>'
            '</next>'
            '</block>'
            '</statement>'
            '</block>'
            '</xml>'
        )
        compiled = library.compile_workspace(xml, "BlocklySoundTest")
        prog = library.CompiledProgram.from_manifest(compiled)
        disasm = prog.disassemble()
        self.assertIn("sound=0 once-wait volume=100", disasm)
        self.assertIn("sound=1 once volume=80", disasm)
        self.assertIn("sound=0 stop volume=0", disasm)
        self.assertIn("OUTPUT_IMAGE", disasm)
        self.assertIn("img=3", disasm)
        self.assertIn("SET_MOTORS", disasm)


    def test_math_primitives_and_modulo_lowering(self):
        """Verify that KnexBox math primitives and modulo methods lower to native PIC instructions."""
        box = KnexBox("MathTest")
        # Constant expressions fold directly into numeric assignments
        box.set_var("c_abs", "abs(-50)")
        box.set_var("c_min", "min(20, 80)")
        box.set_var("c_max", "max(20, 80)")
        box.set_var("c_clamp", "clamp(120, 0, 100)")
        box.set_var("c_mod", "29 % 7")

        # Dynamic assignments lower to conditional branches / while loops
        box.set_var("raw_v", -30)
        box.set_abs("v_abs", "raw_v")
        box.set_min("v_min", "distance(1)", 150)
        box.set_max("v_max", "distance(2)", 40)
        box.set_clamp("v_clamp", "v_abs", 10, 60)
        box.set_modulo("v_mod", "v_abs", 6)
        box.stop_all()

        compiled = box.compile()
        disasm = compiled.disassemble()
        self.assertIn("MAKE", disasm)
        self.assertIn("DECISION", disasm)
        self.assertIn("var5 = 50", disasm)
        self.assertIn("var6 = 20", disasm)
        self.assertIn("var7 = 80", disasm)
        self.assertIn("var8 = 100", disasm)
        self.assertIn("var9 = 1", disasm)

    def test_wait_until_timeout_lowering(self):
        """Verify that KnexBox wait_until with timeout lowers to bounded elapsed_time polling loop."""
        box = KnexBox("WaitTimeout")
        box.wait_until("distance(1) < 120", timeout=2.5, check_interval=0.1)
        box.stop_all()

        compiled = box.compile()
        disasm = compiled.disassemble()
        self.assertIn("MAKE", disasm)
        self.assertIn("DECISION", disasm)
        self.assertIn("elapsed_time()", disasm)
        self.assertIn("sensor(1)", disasm)
        self.assertEqual(compiled.metadata["sensorPorts"], [1])

    def test_trig_and_tail_call_optimization_lowering(self):
        """Verify discrete sin/cos LUT lowering and Self-Tail-Call Optimization (TCO) on KnexBox."""
        box = KnexBox("TrigAndTcoTest")
        box.set_sin("c_sin", 30)
        box.set_cos("c_cos", 60)
        box.set_var("angle", "distance(1)")
        box.set_sin("dyn_sin", "angle")
        box.set_cos("dyn_cos", "angle")

        with box.procedure("countdown", "n"):
            with box.if_condition("n <= 0"):
                box.return_procedure()
            box.output(1, "green")
            box.wait(0.1)
            box.call("countdown", "n - 1")

        box.call("countdown", 5)
        box.stop_all()

        compiled = box.compile()
        disasm = compiled.disassemble()
        self.assertIn("PROCEDURE_START", disasm)
        self.assertIn("GOSUB", disasm)
        self.assertIn("RETURN", disasm)
        self.assertIn("DECISION", disasm)
        self.assertIn("MAKE", disasm)
        self.assertIn("0.5", disasm)

    def test_sqrt_pow_log2_statement_lowering(self):
        """Verify sqrt (Heron), integer pow (RPN tree), and log2 (range reduction + Pade) lowering."""
        box = KnexBox("MathAdvancedTest")
        # Constant folding
        box.set_sqrt("c_sqrt", 144)
        box.set_log2("c_log2", 64)
        box.set_pow("c_pow", 2, 5)

        # Runtime lowering
        box.set_var("dist", "distance(1)")
        box.set_sqrt("r_sqrt", "dist")
        box.set_log2("r_log2", "dist")
        box.set_pow("r_pow3", "dist", 3)
        box.stop_all()

        compiled = box.compile()
        disasm = compiled.disassemble()
        self.assertIn("var5 = 12", disasm)
        self.assertIn("var6 = 6", disasm)
        self.assertIn("var7 = 32", disasm)
        # Heron iteration formula: 0.5 * (var + (dist / var))
        self.assertIn("0.5 * (var9 + (var8 / var9))", disasm)
        # Pade rational fractional log2 formula: ((3 * (_math_tmp - 1)) / (_math_tmp + 1))
        self.assertIn("((3 * (var10 - 1)) / (var10 + 1))", disasm)
        # RPN multiplication tree for pow(dist, 3)
        self.assertIn("(var8 * var8) * var8", disasm)

    def test_while_loop_break_lowering(self):
        """Verify break statements inside bounded while loops compile cleanly to exit."""
        box = KnexBox("WhileBreakTest")
        with box.while_loop("mic() < 70", max_iterations=3):
            box.wait(0.1)
            with box.if_condition("mic() > 80"):
                box.break_loop()
        box.stop_all()

        compiled = box.compile()
        disasm = compiled.disassemble()
        self.assertIn("DECISION", disasm)
        self.assertIn("mic() < 70", disasm)
        self.assertIn("mic() > 80", disasm)
        self.assertIn("SET_MOTORS", disasm)

    def test_acoustic_cadence_lowering(self):
        """Verify standalone acoustic cadence pulse counting lowering."""
        box = KnexBox("CadenceTest")
        box.wait_for_cadence(threshold=70.0, window_sec=0.6, debounce_sec=0.18, result_var="claps")
        with box.if_condition("claps == 1"):
            box.output(0, "green")
            box.motor("A", speed=40)
        with box.else_condition():
            box.output(0, "red")
            box.stop_motor("A")

        compiled = box.compile()
        disasm = compiled.disassemble()
        self.assertIn("mic() > 70", disasm)
        self.assertIn("elapsed_time()", disasm)
        self.assertIn("0.18 s", disasm)
        self.assertIn("0.6", disasm)
        self.assertIn("ch0=green", disasm)
        self.assertIn("ch0=red", disasm)

    def test_microphone_device_cadence_and_events(self):
        """Verify Microphone device methods and event decorators."""
        from knexflow_library.devices import Microphone, Brain

        brain = Brain()
        mic = Microphone(brain=brain)
        self.assertEqual(mic.sound_level(), "mic()")

        mic.wait_for_pulse(threshold=75.0)
        mic.wait_for_cadence(threshold=75.0, window_sec=0.5, debounce_sec=0.15, result_var="beats")
        compiled = brain.box.compile()
        self.assertGreater(compiled.control_program_length, 0)

        # Reactive sound event handler
        brain2 = Brain()
        mic2 = Microphone(brain=brain2)
        @mic2.when_sound_greater_than(72.0)
        def on_clap():
            brain2.box.output(0, "green")

        compiled2 = brain2.box.compile()
        disasm2 = compiled2.disassemble()
        self.assertIn("mic() > 72", disasm2)
        self.assertIn("ch0=green", disasm2)

    def test_text_dsl_when_sound_event(self):
        """Verify text programming language parsing for reactive sound events."""
        code = """
when sound > 70:
    output 0 green
"""
        box = KnexBox.from_text(code, name="SoundEventTest")
        compiled = box.compile()
        disasm = compiled.disassemble()
        self.assertIn("mic() > 70", disasm)
        self.assertIn("ch0=green", disasm)


if __name__ == "__main__":
    unittest.main()

