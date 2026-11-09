"""Tests for VEX-style Event-Driven Programming & Reactive Interrupt Handlers."""

import unittest
from knexflow_library.box import KnexBox
from knexflow_library.disassembler import disassemble_program
from knexflow_library.parser import parse_text


class EventDrivenProgrammingTests(unittest.TestCase):
    """Verify VEXcode-aligned event handlers: when started, when button pressed/released,

    when distance < / >, when timer, and periodic every N seconds.
    """

    def test_when_started_fluent_and_compilation(self):
        box = KnexBox("When Started Test")
        with box.when_started():
            box.motor("A", speed=50)
            box.wait(0.5)
            box.stop("all")

        xml = box.to_xml()
        self.assertIn('<block type="knex_start">', xml)
        self.assertIn('<field name="MOTOR">A</field>', xml)

        compiled = box.compile()
        self.assertIsNotNone(compiled)
        self.assertGreater(compiled.control_program_length, 0)

    def test_when_button_pressed_and_released(self):
        box = KnexBox("Button Events")
        with box.when_started():
            box.motor("A", speed=40)

        with box.when_button_pressed(port=1):
            box.stop("all")

        with box.when_button_released(port=1):
            box.motor("A", speed=30)

        xml = box.to_xml()
        self.assertIn('knex_thread_def', xml)
        self.assertIn('button(1) == 1', xml)
        self.assertIn('button(1) == 0', xml)

        compiled = box.compile()
        self.assertIsNotNone(compiled)
        self.assertGreater(compiled.control_program_length, 0)

    def test_when_distance_interrupts(self):
        box = KnexBox("Distance Events")
        with box.when_started():
            box.motor("A", speed=50)
            box.motor("B", speed=50)

        with box.when_distance_less_than(port=2, threshold_mm=160.0):
            box.stop("all")

        with box.when_distance_greater_than(port=2, threshold_mm=320.0):
            box.motor("A", speed=60)

        xml = box.to_xml()
        self.assertIn('distance(2) &lt; 160.0', xml)
        self.assertIn('distance(2) &gt; 320.0', xml)

        compiled = box.compile()
        self.assertIsNotNone(compiled)

    def test_when_timer_and_every_periodic(self):
        box = KnexBox("Timer Events")
        with box.when_started():
            box.motor("A", speed=30)

        with box.when_timer_elapsed(seconds=3.0):
            box.stop("all")

        with box.every(seconds=1.5):
            box.wait(0.1)

        xml = box.to_xml()
        self.assertIn('<block type="knex_stop_thread">', xml)
        self.assertIn('<block type="knex_loop_forever">', xml)

        compiled = box.compile()
        self.assertIsNotNone(compiled)

    def test_decorator_syntax(self):
        box = KnexBox("Decorator Test")

        @box.when_started
        def start_routine():
            box.motor("A", speed=45)

        @box.when_button_pressed(port=1)
        def on_press():
            box.stop("all")

        @box.when_distance_less_than(port=2, threshold_mm=180.0)
        def on_obstacle():
            box.stop("all")

        xml = box.to_xml()
        self.assertIn('button(1) == 1', xml)
        self.assertIn('distance(2) &lt; 180.0', xml)
        compiled = box.compile()
        self.assertIsNotNone(compiled)

    def test_parser_python_style_events(self):
        source = """
        when started:
            motor A forward 50
            wait 0.2

        when button(1) pressed:
            stop all

        when button(1) released:
            motor A forward 30

        when distance(2) < 150:
            motor A reverse 40

        when distance(2) > 300:
            motor A forward 60

        when timer > 4.0:
            stop all

        every 2.0 seconds:
            wait 0.1
        """
        box = parse_text(source, name="Python Event Program")
        compiled = box.compile()
        self.assertIsNotNone(compiled)
        self.assertGreater(compiled.control_program_length, 0)

        # Check disassembly for multi-thread headers
        disasm = disassemble_program(compiled)
        self.assertIn("THREAD_START", disasm)

    def test_parser_basic_style_events(self):
        source = """
        When Started
            motor A forward 50
            wait 0.2
        EndWhen

        When Button(1) Pressed
            stop all
        EndWhen

        When Distance(2) < 150
            motor A reverse 40
        EndWhen

        When Timer > 4.0
            stop all
        EndWhen

        Every 1.0 Seconds
            wait 0.1
        EndEvery
        """
        box = parse_text(source, name="BASIC Event Program")
        compiled = box.compile()
        self.assertIsNotNone(compiled)
        self.assertGreater(compiled.control_program_length, 0)

    def test_empty_event_handler_rejected(self):
        box = KnexBox("Empty Handler")
        with self.assertRaises(ValueError):
            with box.when_button_pressed(port=1):
                pass


if __name__ == "__main__":
    unittest.main()
