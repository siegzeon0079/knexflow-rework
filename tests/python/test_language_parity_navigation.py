"""Tests for language parity control structures and educational navigation primitives."""

import unittest
from knexflow_library.box import KnexBox
from knexflow_library.parser import parse_text, compile_text


class LanguageParityAndNavigationTests(unittest.TestCase):
    """Verify control structure parity (Wait Until, ElseIf, Switch/Case, Repeat Until, For)

    and Item 73 navigation primitives (drive_distance, turn_degrees, pivot_turn, steer,
    line_follower, wall_follower, obstacle_avoidance).
    """

    def test_wait_until_fluent_and_compilation(self):
        box = KnexBox("Wait Until Test")
        box.wait_until("button(1) == 1", max_iterations=25, check_interval=0.1)
        xml = box.to_xml()
        self.assertIn('<field name="CONDITION">not (button(1) == 1)</field>', xml)
        self.assertIn('<field name="MAX_ITERATIONS">25</field>', xml)
        self.assertIn('<block type="knex_wait">', xml)
        self.assertIn('<field name="SECONDS">0.1</field>', xml)

        # Compiles to valid package
        compiled = box.compile()
        self.assertIsNotNone(compiled)
        self.assertGreater(compiled.control_program_length, 0)

    def test_repeat_until_fluent_and_compilation(self):
        box = KnexBox("Repeat Until Test")
        with box.repeat_until("distance(2) < 150", max_iterations=15):
            box.motor("A", speed=30)
            box.wait(0.2)
        xml = box.to_xml()
        self.assertIn('<field name="CONDITION">not (distance(2) &lt; 150)</field>', xml)
        self.assertIn('<field name="MAX_ITERATIONS">15</field>', xml)
        compiled = box.compile()
        self.assertIsNotNone(compiled)

    def test_elif_condition_chaining(self):
        box = KnexBox("Elif Chain Test")
        with box.if_condition("button(1) == 1"):
            box.motor("A", speed=20)
        with box.elif_condition("button(2) == 1"):
            box.motor("A", speed=40)
        with box.elif_condition("distance(2) < 100"):
            box.motor("A", speed=60)
        with box.else_branch():
            box.stop("all")

        xml = box.to_xml()
        self.assertIn('<field name="CONDITION">button(1) == 1</field>', xml)
        self.assertIn('<field name="CONDITION">button(2) == 1</field>', xml)
        self.assertIn('<field name="CONDITION">distance(2) &lt; 100</field>', xml)
        self.assertIn('<statement name="ELSE">', xml)
        compiled = box.compile()
        self.assertIsNotNone(compiled)

    def test_for_range_fluent(self):
        box = KnexBox("For Range Test")
        with box.for_range("i", 1, 5, step=1):
            box.motor("A", speed=30)
            box.wait(0.2)
        xml = box.to_xml()
        self.assertIn('<block type="knex_variable_set">', xml)
        self.assertIn('<field name="NAME">i</field>', xml)
        self.assertIn('<field name="CONDITION">i &lt;= 5</field>', xml)
        compiled = box.compile()
        self.assertIsNotNone(compiled)

    def test_switch_case_default_fluent(self):
        box = KnexBox("Switch Test")
        box.set_var("state", 1)
        with box.switch("state") as sw:
            with sw.case(1):
                box.motor("A", speed=20)
            with sw.case(2, 3):
                box.motor("A", speed=40)
            with sw.case_range(4, 6):
                box.motor("A", speed=60)
            with sw.default():
                box.stop("all")

        xml = box.to_xml()
        self.assertIn('<field name="CONDITION">state == 1</field>', xml)
        self.assertIn('<field name="CONDITION">state == 2 or state == 3</field>', xml)
        self.assertIn('<field name="CONDITION">(state &gt;= 4 and state &lt;= 6)</field>', xml)
        compiled = box.compile()
        self.assertIsNotNone(compiled)

    def test_drive_distance_and_turn_degrees(self):
        box = KnexBox("Navigation Test")
        # Drive forward 25.0 cm at 60% speed
        box.drive_distance(25.0, speed=60, direction="forward")
        # Spin turn right 90 degrees at 40% speed
        box.turn_degrees(90.0, speed=40, direction="right")
        # Pivot turn on right wheel 45 degrees
        box.pivot_turn(45.0, speed=40, direction="left", pivot_on="right")
        # Steer with curve ratio
        box.steer(30.0, speed=50, rotations=1.5)

        compiled = box.compile()
        self.assertIsNotNone(compiled)
        self.assertGreater(compiled.control_program_length, 0)

    def test_autonomous_line_follower_primitive(self):
        box = KnexBox("Line Follower Robot")
        box.line_follower(
            left_sensor_port=3,
            right_sensor_port=4,
            threshold=200,
            base_speed=40,
            turn_speed=15,
            sensor_type="distance",
        )
        compiled = box.compile()
        self.assertIsNotNone(compiled)

        # Also verify live light-based line follower XML generation
        box_light = KnexBox("Live Line Follower")
        box_light.line_follower(
            left_sensor_port=3,
            right_sensor_port=4,
            threshold=50,
            base_speed=40,
            turn_speed=20,
            sensor_type="light",
        )
        xml = box_light.to_xml()
        self.assertIn('<field name="NAME">__l_opt</field><field name="VALUE">light(3)</field>', xml)
        self.assertIn('<field name="NAME">__r_opt</field><field name="VALUE">light(4)</field>', xml)
        self.assertIn("__l_opt &gt;= 50 and __r_opt &gt;= 50", xml)
        self.assertIn("knex_while", xml)

    def test_autonomous_wall_follower_primitive(self):
        box = KnexBox("Wall Follower Robot")
        box.wall_follower(distance_port=2, target_distance_mm=220.0, tolerance_mm=30.0, base_speed=35)
        compiled = box.compile()
        self.assertIsNotNone(compiled)

    def test_autonomous_obstacle_avoidance_primitive(self):
        box = KnexBox("Obstacle Avoidance Robot")
        box.obstacle_avoidance(distance_port=2, stop_distance_mm=160.0, speed=45, backup_cm=10.0, turn_degrees=90.0)
        compiled = box.compile()
        self.assertIsNotNone(compiled)

    def test_parser_python_style_control_structures_and_nav(self):
        source = """
        wait until button(1) == 1 max 20
        drive forward 20 cm at 60
        turn right 90 deg at 40
        steer 20 at 50 for 2 rotations
        set state = 2
        switch state:
            case 1:
                motor A forward 30
            case 2, 3:
                motor A forward 60
            case 4 to 8:
                motor A forward 90
            default:
                stop all
        for step_idx = 1 to 4:
            wait 0.2
        if distance(2) < 150:
            motor A reverse 30
        elif distance(2) < 300:
            motor A forward 20
        else:
            stop all
        """
        box = parse_text(source, name="Python Syntax Program")
        compiled = box.compile()
        self.assertIsNotNone(compiled)
        self.assertGreater(compiled.control_program_length, 0)

    def test_parser_basic_style_block_terminators(self):
        source = """
        If button(1) == 1 Then
            motor A forward 50
        ElseIf distance(2) < 150 Then
            motor A reverse 50
        Else
            stop all
        EndIf

        Wait Until button(1) == 1 Max 10
        EndWaitUntil

        set state = 1
        Switch state
        Case 1, 3
            motor A forward 25
        Case 2 To 5
            motor A forward 75
        Default
            stop all
        EndSwitch

        For count = 1 To 5 Step 1
            wait 0.1
        Next count

        Repeat Until distance(2) < 200 Max 15
            motor A forward 40
        EndRepeat
        """
        box = parse_text(source, name="BASIC Syntax Program")
        compiled = box.compile()
        self.assertIsNotNone(compiled)
        self.assertGreater(compiled.control_program_length, 0)

    def test_custom_synth_sweep_and_variable_for_times_parity(self):
        """Verify Python KinexBasic parser supports custom synth sweeps and variable loop counts."""
        source = """
        set count = 3
        for count times:
            play synth square from 440 to 880 for 0.3
            wait 0.1
        """
        box = parse_text(source, name="Custom Synth and Var Loop")
        compiled = box.compile()
        self.assertIsNotNone(compiled)
        self.assertGreater(compiled.control_program_length, 0)
        self.assertGreater(compiled.sound_length, 0)

    def test_binary_button_comparison_normalization(self):
        """Verify Python KinexBasic parser normalizes equivalent binary button comparisons (> 0, <= 0, etc.)."""
        source = """
        if button(1) > 0:
            wait 0.2
        if button(2) <= 0:
            wait 0.2
        if 0 < button(3):
            wait 0.2
        while button(1) >= 1 max 5:
            wait 0.1
        """
        box = parse_text(source, name="Button Comparison Normalization")
        compiled = box.compile()
        self.assertIsNotNone(compiled)
        self.assertGreater(compiled.control_program_length, 0)


if __name__ == "__main__":
    unittest.main()
