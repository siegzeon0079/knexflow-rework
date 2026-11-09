#!/usr/bin/env python3
"""Unit tests for the educational robotics device abstraction layer (knexflow_library.devices)."""

from __future__ import annotations

import unittest
from knexflow_library.devices import (
    FORWARD,
    REVERSE,
    LEFT,
    RIGHT,
    MM,
    INCHES,
    CM,
    DEGREES,
    TURNS,
    ROTATIONS,
    SECONDS,
    MSEC,
    PERCENT,
    Color,
    Ports,
    SoundType,
    Brain,
    Drivetrain,
    Motor,
    Bumper,
    Distance,
    DistanceSensor,
    TouchLED,
    when_started,
    every,
    wait,
    reset_active_brain,
)


class DeviceAbstractionTests(unittest.TestCase):
    def setUp(self) -> None:
        reset_active_brain()

    def tearDown(self) -> None:
        reset_active_brain()

    def test_canonical_constants_and_enums(self) -> None:
        self.assertEqual(FORWARD, "forward")
        self.assertEqual(REVERSE, "reverse")
        self.assertEqual(LEFT, "left")
        self.assertEqual(RIGHT, "right")
        self.assertEqual(MM, "mm")
        self.assertEqual(INCHES, "inches")
        self.assertEqual(DEGREES, "degrees")
        self.assertEqual(TURNS, "turns")
        self.assertEqual(SECONDS, "seconds")
        self.assertEqual(MSEC, "msec")
        self.assertEqual(PERCENT, "%")

        self.assertEqual(Ports.PORT_A, "A")
        self.assertEqual(Ports.PORT_B, "B")
        self.assertEqual(Ports.PORT_1, 1)
        self.assertEqual(Ports.PORT_2, 2)

        self.assertEqual(Color.RED, "red")
        self.assertEqual(Color.GREEN, "green")
        self.assertEqual(Color.OFF, "off")

    def test_brain_screen_and_timer(self) -> None:
        brain = Brain("Test Brain")
        brain.screen.print("HELLO ROBOT", line=1)
        brain.screen.print_line(2, "SYSTEM ON")
        brain.screen.clear_screen()
        brain.timer.reset()
        brain.play_sound(SoundType.BEEP, duration=0.1)

        xml = brain.box.to_xml()
        self.assertIn('<block type="knex_display_text">', xml)
        self.assertIn('<field name="TEXT">HELLO ROBOT</field>', xml)
        self.assertIn('<block type="knex_display_clear">', xml)
        self.assertIn('<block type="knex_variable_set">', xml)  # timer reset

    def test_motor_velocity_and_rotations(self) -> None:
        brain = Brain("Motor Test")
        motor = Motor(Ports.C, brain=brain)
        motor.set_velocity(60, PERCENT)
        motor.spin(FORWARD)
        motor.spin_for(REVERSE, 180, DEGREES)  # 180 deg = 0.5 rotations
        motor.spin_for(FORWARD, 2.5, TURNS)
        motor.stop()

        blocks = brain.box._current_scope
        self.assertEqual(blocks[0].block_type, "knex_motor_run")
        self.assertEqual(blocks[0].fields["SPEED"], "60")
        self.assertEqual(blocks[0].fields["DIRECTION"], "fwd")

        self.assertEqual(blocks[1].block_type, "knex_motor_rotations")
        self.assertEqual(blocks[1].fields["ROTATIONS"], "0.5")
        self.assertEqual(blocks[1].fields["DIRECTION"], "rev")

        self.assertEqual(blocks[2].block_type, "knex_motor_rotations")
        self.assertEqual(blocks[2].fields["ROTATIONS"], "2.5")

        self.assertEqual(blocks[3].block_type, "knex_stop_motors")
        self.assertEqual(blocks[3].fields["MOTOR"], "c")

    def test_drivetrain_motion_and_units(self) -> None:
        brain = Brain("Drivetrain Test")
        dt = Drivetrain(left_motor=Ports.A, right_motor=Ports.B, brain=brain)
        dt.set_drive_velocity(45, PERCENT)
        dt.set_turn_velocity(30, PERCENT)

        # MM drive: 200 mm = 20 cm
        dt.drive_for(FORWARD, 200, MM)
        # Inches drive: 10 inches = 25.4 cm
        dt.drive_for(REVERSE, 10, INCHES)
        # Continuous drive
        dt.drive(FORWARD)
        # Turn in degrees: 90 degrees
        dt.turn_for(RIGHT, 90, DEGREES)
        # Continuous turn
        dt.turn(LEFT)
        dt.stop()

        xml = brain.box.to_xml()
        self.assertIn('knex_motor_pair', xml)
        self.assertIn('knex_stop_motors', xml)

    def test_bumpers_and_distance_events(self) -> None:
        brain = Brain("Sensor Events")
        bumper = Bumper(Ports.PORT_1, brain=brain)
        distance = Distance(Ports.PORT_2, brain=brain)
        touch_led = TouchLED(0, brain=brain)

        @bumper.pressed
        def on_bump():
            touch_led.set_color(Color.RED)
            brain.box.stop("all")

        @bumper.released
        def on_release():
            touch_led.off()

        @distance.found_object(150, MM)
        def on_near():
            touch_led.set_color(Color.YELLOW)

        @distance.lost_object(10, INCHES)  # 254 mm
        def on_far():
            touch_led.set_color(Color.GREEN)

        self.assertEqual(len(brain.box._threads), 4)
        xml = brain.box.to_xml()
        self.assertIn('knex_thread_def', xml)
        self.assertIn('button(1) == 1', xml)
        self.assertIn('button(1) == 0', xml)
        self.assertIn('distance(2) &lt; 150', xml)
        self.assertIn('distance(2) &gt; 254', xml)

    def test_global_decorators_and_wait(self) -> None:
        brain = Brain("Autonomous Program")
        dt = Drivetrain(Ports.A, Ports.B, brain=brain)

        @when_started
        def start_routine():
            dt.drive_for(FORWARD, 100, MM)
            wait(500, MSEC)  # 0.5 s
            wait(1.5, SECONDS)
            dt.stop()

        @every(2.0)
        def heartbeat():
            brain.box.output(0, "green")
            brain.box.wait(0.1)
            brain.box.output(0, "off")

        # Top-level chart blocks from when_started
        self.assertTrue(len(brain.box._blocks) > 0)
        # Periodic thread from every
        self.assertEqual(len(brain.box._threads), 1)

    def test_full_device_program_compilation(self) -> None:
        brain = Brain("VEX Transition Robot")
        dt = Drivetrain(Ports.A, Ports.B, wheel_diameter=54.0, track_width=135.0, brain=brain)
        arm = Motor(Ports.C, brain=brain)
        bumper = Bumper(Ports.PORT_1, brain=brain)
        distance = DistanceSensor(Ports.PORT_2, brain=brain)
        led = TouchLED(0, brain=brain)

        @when_started
        def main_run():
            brain.screen.print("AUTONOMOUS RUN", line=1)
            dt.set_drive_velocity(50, PERCENT)
            dt.drive_for(FORWARD, 150, MM)
            dt.turn_for(RIGHT, 90, DEGREES)
            arm.spin_for(FORWARD, 90, DEGREES)
            dt.drive(FORWARD)

        @bumper.pressed
        def emergency_stop():
            dt.stop()
            led.set_color(Color.RED)
            brain.play_sound(SoundType.BEEP)

        @distance.found_object(180, MM)
        def evade():
            dt.stop()
            dt.drive_for(REVERSE, 100, MM)
            dt.turn_for(LEFT, 90, DEGREES)
            dt.drive(FORWARD)

        # Compile down to official binary bytecode
        compiled = brain.compile()
        self.assertEqual(len(compiled.bytecode), 32768)

        # Strict disassembly verification
        disasm = brain.disassemble()
        self.assertIn("THREAD_START", disasm)
        self.assertIn("OUTPUT_TEXT", disasm)
        self.assertIn("SET_MOTORS", disasm)

    def test_blockly_xml_with_navigation_and_threads_compiles(self) -> None:
        from knexflow_library.compiler import compile_workspace
        xml = (
            '<xml xmlns="https://developers.google.com/blockly/xml">'
            '<block type="knex_start">'
            '<statement name="DO">'
            '<block type="knex_drive_distance">'
            '<field name="DIRECTION">forward</field>'
            '<field name="DISTANCE">250</field>'
            '<field name="UNIT">mm</field>'
            '<field name="SPEED">50</field>'
            '<next>'
            '<block type="knex_turn_degrees">'
            '<field name="DIRECTION">right</field>'
            '<field name="DEGREES">90</field>'
            '<field name="SPEED">35</field>'
            '<next>'
            '<block type="knex_display_image">'
            '<field name="IMAGE">2</field>'
            '<next>'
            '<block type="knex_stop_motors"><field name="MOTOR">all</field></block>'
            '</next>'
            '</block>'
            '</next>'
            '</block>'
            '</next>'
            '</block>'
            '</statement>'
            '</block>'
            '<block type="knex_thread_def">'
            '<field name="NAME">beacon</field>'
            '<statement name="DO">'
            '<block type="knex_loop_forever">'
            '<statement name="DO">'
            '<block type="knex_output_value"><field name="OUTPUT">0</field><field name="VALUE">green</field>'
            '<next><block type="knex_wait"><field name="SECONDS">0.5</field>'
            '<next><block type="knex_output_value"><field name="OUTPUT">0</field><field name="VALUE">off</field>'
            '<next><block type="knex_wait"><field name="SECONDS">0.5</field></block></next>'
            '</block></next></block></next></block>'
            '</statement>'
            '</block>'
            '</statement>'
            '</block>'
            '</xml>'
        )
        res = compile_workspace(xml, "BlocklyNavigationTest")
        self.assertTrue(res["controlProgramLength"] > 100)
        self.assertIn("A", res["motorPorts"])
        self.assertIn("B", res["motorPorts"])


if __name__ == "__main__":
    unittest.main()
