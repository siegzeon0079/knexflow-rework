import unittest
from datetime import datetime

from knexflow_library import KnexBox, compile_text, parse_text


class TextParserTests(unittest.TestCase):
    def test_parse_basic_commands(self):
        text = """
        motor A forward 40
        wait 1.5
        motor B reverse rotations 2 at 35
        stop all
        """
        box = parse_text(text, name="Basic")
        compiled = box.compile()
        disasm = compiled.disassemble()
        self.assertIn("SET_MOTORS", disasm)
        self.assertIn("A:fwd@40", disasm)
        self.assertIn("WAIT", disasm)
        self.assertIn("B:rev@35", disasm)

    def test_parse_constants_and_arrays(self):
        text = """
        const BASE_SPEED = 30
        const DURATION = 2
        array buffer[2]
        set buffer[0] = BASE_SPEED + 10
        wait DURATION
        motor A forward buffer[0]
        """
        box = KnexBox.from_text(text, name="ConstArray")
        compiled = box.compile()
        disasm = compiled.disassemble()
        self.assertIn("MAKE", disasm)
        self.assertIn("WAIT", disasm)

    def test_parse_threads_and_procedures(self):
        text = """
        motor A forward 50
        call Flash times 2
        wait 1

        procedure Flash:
            output 1 red
            wait 0.2
            output 1 off
            wait 0.2

        thread Sentry:
            loop:
                if distance(2) < 150:
                    output 2 yellow
                    sound 0 wait
                    break
                wait 0.1
        """
        box = parse_text(text, name="ThreadProc")
        compiled = box.compile()
        disasm = compiled.disassemble()
        self.assertIn("THREAD_0_ENTRY:", disasm)
        self.assertIn("PROCEDURE_START", disasm)
        self.assertIn("THREAD_START", disasm)
        self.assertIn("GOSUB", disasm)
        self.assertIn("OUTPUT_SOUND", disasm)

    def test_parse_display_and_sounds(self):
        text = """
        display clear
        display line 1 "ROBOT READY"
        display image 4
        sound 0 wait
        sound 1 once at 80%
        stop sound
        """
        box = parse_text(text, name="AudioVisual")
        compiled = box.compile()
        disasm = compiled.disassemble()
        self.assertIn("OUTPUT_TEXT", disasm)
        self.assertIn("ROBOT READY", disasm)
        self.assertIn("OUTPUT_IMAGE", disasm)
        self.assertIn("img=4", disasm)
        self.assertIn("OUTPUT_SOUND", disasm)
        self.assertIn("sound=0 once-wait volume=100", disasm)
        self.assertIn("sound=1 once volume=80", disasm)
        self.assertIn("sound=0 stop volume=0", disasm)

    def test_parse_loops_break_continue_and_timers(self):
        text = """
        set t0 = timer()
        loop:
            if elapsed_time() - t0 > 10:
                break
            if random() > 0.5:
                continue
            motor A forward 30
            wait 0.5
        """
        prog = compile_text(text, name="LoopTimer")
        self.assertGreater(len(prog.control_program), 0)
        self.assertIn("LoopTimer", prog.name)
        box = parse_text(text)
        disasm = box.compile().disassemble()
        self.assertIn("DECISION", disasm)
        self.assertIn("var5 = elapsed_time()", disasm)
        self.assertIn("MAKE", disasm)

    def test_parse_sensors_as_value_expressions_and_display(self):
        text = """
        set d = distance(1)
        set b = button(2)
        set l = light(3)
        set t = timer()
        set r = random()
        display line 1 "Dist: {distance(1)}"
        display line 2 "Val: {d} mm"
        stop all
        """
        prog = compile_text(text, name="SensorsVal")
        self.assertGreater(len(prog.control_program), 0)
        self.assertIn(1, prog.metadata["sensorPorts"])
        self.assertIn(3, prog.metadata["sensorPorts"])
        box = parse_text(text)
        disasm = box.compile().disassemble()
        self.assertIn("MAKE", disasm)
        self.assertIn("OUTPUT_TEXT", disasm)
        self.assertIn("Dist: {distance(1)}", disasm)

    def test_parse_semantic_output_aliases(self):
        text = """
        set LED output 1 to YELLOW
        set output 2 to green
        set led 1 to red
        set output 2 to not set
        set sensor led 3 to on
        set sensor-gain 3 to S2
        stop all
        """
        box = parse_text(text, name="Outputs")
        compiled = box.compile()
        disasm = compiled.disassemble()
        self.assertIn("SET_OUTPUTS", disasm)
        self.assertIn("ch0=yellow", disasm)
        self.assertIn("ch1=green", disasm)
        self.assertIn("ch0=red", disasm)
        self.assertIn("ch1=unchanged", disasm)

    def test_parse_math_primitives_and_modulo(self):
        text = """
        const C_ABS = abs(-25)
        const C_MIN = min(15, 45)
        const C_MAX = max(10, 80)
        const C_CLAMP = clamp(150, 0, 100)
        const C_MOD = 17 % 5
        set raw_spd = -35
        let spd = abs(raw_spd)
        set bound_spd = clamp(spd, 10, 50)
        set min_reading = min(distance(1), 200)
        set max_reading = max(distance(2), 50)
        set rem = spd % 8
        stop all
        """
        box = parse_text(text, name="MathDsl")
        compiled = box.compile()
        disasm = compiled.disassemble()
        self.assertIn("MAKE", disasm)
        self.assertIn("DECISION", disasm)
        self.assertIn("SET_MOTORS", disasm)
        self.assertIn("var6 = var5", disasm)
        self.assertIn("var6 = 0 - var6", disasm)
        self.assertIn("var10 = var10 - 8", disasm)

    def test_parse_sqrt_pow_log2(self):
        text = """
        const C_SQRT = sqrt(81)
        const C_LOG2 = log2(32)
        const C_POW = pow(3, 4)
        set d = distance(1)
        set root = sqrt(d)
        set lg = log2(d)
        set cube = pow(d, 3)
        stop all
        """
        box = parse_text(text, name="SqrtPowLog2Dsl")
        compiled = box.compile()
        disasm = compiled.disassemble()
        self.assertIn("MAKE", disasm)
        self.assertIn("DECISION", disasm)
        self.assertIn("0.5 * (var6 + (var5 / var6))", disasm)
        self.assertIn("((3 * (var7 - 1)) / (var7 + 1))", disasm)
        self.assertIn("(var5 * var5) * var5", disasm)

    def test_parse_wait_until_timeout_and_else(self):
        text = """
        wait until distance(1) < 150 timeout 2.0
        wait until button(2) == 1 timeout 3.0s:
            motor A forward 40
        else:
            stop all
        """
        box = parse_text(text, name="WaitTimeoutDsl")
        compiled = box.compile()
        disasm = compiled.disassemble()
        self.assertIn("MAKE", disasm)
        self.assertIn("DECISION", disasm)
        self.assertIn("elapsed_time()", disasm)
        self.assertIn("sensor(1)", disasm)
        self.assertIn("button(2)", disasm)

    def test_parse_parameterized_procedures_and_calls(self):
        text = """
        def MoveArm(p_spd, p_sec):
            motor A forward p_spd
            wait p_sec
            stop motor A

        MoveArm(50, 0.5)
        call MoveArm(p_spd=30, p_sec=1.0) times 2
        """
        box = parse_text(text, name="ParamsProc")
        compiled = box.compile()
        disasm = compiled.disassemble()
        self.assertIn("PROCEDURE_START", disasm)
        self.assertIn("GOSUB", disasm)
        self.assertIn("SET_MOTORS", disasm)
        self.assertIn("MAKE", disasm)

    def test_parse_procedure_early_return(self):
        text = """
        def CheckSensor(p_thresh):
            motor A forward 40
            return
            wait 0.5
            stop motor A

        CheckSensor(50)
        """
        box = parse_text(text, name="EarlyRetProc")
        compiled = box.compile()
        disasm = compiled.disassemble()
        self.assertIn("PROCEDURE_START", disasm)
        self.assertIn("RETURN", disasm)
        self.assertIn("GOSUB", disasm)

    def test_parse_drivetrain_geometry_recalibration(self):
        text = """
        drivetrain left=C right=D wheel_diameter=32 track_width=110
        drive forward 20 cm at 40
        turn right 90 deg at 35
        """
        box = parse_text(text, name="CustomDrivetrain")
        compiled = box.compile()
        disasm = compiled.disassemble()
        # Verify Motors C and D are used rather than default A and B
        self.assertIn("rotations 1.989", disasm)
        self.assertIn("rotations 0.859", disasm)
        self.assertIn("C:fwd@40, D:fwd@40 wait=CD", disasm)
        self.assertIn("motors CD", disasm)

    def test_parse_line_follower_macro(self):
        text = """
        follow_line sensor 3 threshold 50 speed 40 iterations 10
        """
        box = parse_text(text, name="LineFollowerTest")
        compiled = box.compile()
        disasm = compiled.disassemble()
        self.assertIn("DECISION", disasm)
        self.assertIn("light", disasm)
        self.assertIn("SET_MOTORS", disasm)

    def test_thread_synchronization_and_join(self):
        text = """
        thread worker:
            motor B forward 40
            wait 0.2
            stop motor B

        motor A forward 30
        wait for thread worker
        stop motor A
        """
        box = parse_text(text, name="ThreadJoinTest")
        compiled = box.compile()
        disasm = compiled.disassemble()
        self.assertIn("THREAD_0_ENTRY", disasm)
        self.assertIn("THREAD_1_ENTRY", disasm)
        self.assertIn("var5 = 0", disasm)
        self.assertIn("var5 = 1", disasm)
        self.assertIn("var5 != 1", disasm)

    def test_thread_join_missing_thread_raises_error(self):
        text = """
        wait for thread ghost
        """
        box = parse_text(text, name="MissingThreadTest")
        with self.assertRaises(ValueError):
            box.compile()

    def test_bounded_dynamic_array_switch_ladder(self):
        text = """
        array speeds[3]
        set i = timer()
        set speeds[i] = 60
        set active_speed = speeds[i]
        motor A forward active_speed
        """
        box = parse_text(text, name="DynArrayTest")
        compiled = box.compile()
        disasm = compiled.disassemble()
        self.assertIn("DECISION", disasm)
        self.assertIn("MAKE", disasm)
        self.assertIn("SET_MOTORS", disasm)

    def test_dynamic_array_exceeding_8_elements_rejected(self):
        text = """
        array big[9]
        set i = timer()
        set big[i] = 10
        """
        with self.assertRaises(SyntaxError):
            parse_text(text, name="TooBigArray")

    def test_trig_and_tail_call_optimization_in_text_dsl(self):
        text = """
        const HALF_SIN = sin(30)
        const ZERO_COS = cos(90)
        set c_sin = sin(90)
        set c_cos = cos(180)
        set ang = distance(1)
        set y = sin(ang)
        set x = cos(ang)

        def countdown(n):
            if n <= 0:
                return
            output 1 green
            wait 0.1
            call countdown(n - 1)

        call countdown(4)
        stop all
        """
        box = parse_text(text, name="TrigTcoDsl")
        compiled = box.compile()
        disasm = compiled.disassemble()
        self.assertIn("PROCEDURE_START", disasm)
        self.assertIn("GOSUB", disasm)
        self.assertIn("RETURN", disasm)
        self.assertIn("DECISION", disasm)
        self.assertIn("MAKE", disasm)


if __name__ == "__main__":
    unittest.main()
