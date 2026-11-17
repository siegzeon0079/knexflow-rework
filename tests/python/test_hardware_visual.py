"""Unit tests for the hardware visual submodule."""

import sys
import tempfile
import unittest
import xml.etree.ElementTree as ET
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "python"))

import knexflow_library as library
from knexflow_library import KnexBox
from knexflow_library.visual import (
    HardwareState,
    LcdState,
    MotorState,
    OutputState,
    SensorState,
    extract_hardware_state,
    render_dashboard,
    render_html,
    render_svg,
)


class HardwareVisualTests(unittest.TestCase):
    def setUp(self):
        self.box = KnexBox("Rover Pilot")
        self.box.motor("A", speed=50, direction="forward")
        self.box.motor("B", speed=30, direction="reverse", rotations=2.5)
        self.box.output(channel=0, value="green")
        self.box.output(channel=1, value="red")
        self.box.led(port=2, on=True)
        self.box.gain(port=2, gain=1)
        self.box.display_text(line=0, text="System Armed")
        self.box.display_text(line=1, text="Battery: 98%")
        with self.box.while_loop("distance(1) > 100", max_iterations=3):
            self.box.wait(1.0)

    def test_extract_hardware_state_from_knex_box(self):
        state = extract_hardware_state(self.box)
        self.assertIsInstance(state, HardwareState)
        self.assertEqual(state.program_name, "Rover Pilot")

        # Motors
        self.assertTrue(state.motors["A"].connected)
        self.assertEqual(state.motors["A"].speed, 50)
        self.assertEqual(state.motors["A"].direction, "fwd")
        self.assertEqual(state.motors["A"].display_direction, "Forward")

        self.assertTrue(state.motors["B"].connected)
        self.assertEqual(state.motors["B"].speed, 30)
        self.assertEqual(state.motors["B"].direction, "rev")
        self.assertEqual(state.motors["B"].rotations, 2.5)
        self.assertEqual(state.motors["B"].display_direction, "Reverse")

        self.assertFalse(state.motors["C"].connected)
        self.assertFalse(state.motors["D"].connected)

        # Outputs
        self.assertEqual(state.outputs[0].color, "green")
        self.assertEqual(state.outputs[0].hex_color, "#22c55e")
        self.assertEqual(state.outputs[1].color, "red")
        self.assertEqual(state.outputs[1].hex_color, "#ef4444")

        # Sensors
        self.assertEqual(state.sensors[1].sensor_type, "distance")
        self.assertEqual(state.sensors[1].display_name, "Ultrasonic Distance")

        self.assertEqual(state.sensors[2].sensor_type, "colour-light")
        self.assertTrue(state.sensors[2].led_on)
        self.assertEqual(state.sensors[2].gain, 1)
        self.assertIn("LED ON", state.sensors[2].display_value)

        # LCD
        self.assertEqual(state.lcd.lines[0], "System Armed")
        self.assertEqual(state.lcd.lines[1], "Battery: 98%")
        self.assertEqual(state.lcd.lines[2], "")

    def test_render_svg_produces_valid_scalable_xml(self):
        svg = render_svg(self.box)
        self.assertIn("<svg", svg)
        self.assertIn("</svg>", svg)
        self.assertIn("K'NEX CONTROL BOX", svg)
        self.assertIn("PORT A", svg)
        self.assertIn("PORT B", svg)
        self.assertIn("50%", svg)
        self.assertIn("System Armed", svg)
        self.assertIn("Battery: 98%", svg)
        self.assertIn("CH 0", svg)

        # Parse with ElementTree to verify SVG XML validity
        root = ET.fromstring(svg)
        self.assertEqual(root.tag.rsplit("}", 1)[-1], "svg")
        self.assertEqual(root.get("viewBox"), "0 0 900 640")

    def test_render_html_page_structure(self):
        html_page = render_html(self.box)
        self.assertIn("<!DOCTYPE html>", html_page)
        self.assertIn("K'NEX FLOW HARDWARE DIGITAL TWIN", html_page)
        self.assertIn("<svg", html_page)
        self.assertIn("Rover Pilot", html_page)

    def test_render_dashboard_terminal_output(self):
        dash = render_dashboard(self.box, use_color=False)
        self.assertIn("K'NEX CONTROL BOX", dash)
        self.assertIn("MOTORS (A – D):", dash)
        self.assertIn("TRILEDS:", dash)
        self.assertIn("LCD DISPLAY:", dash)
        self.assertIn("System Armed", dash)
        self.assertIn("[A] ▶ FWD 50%", dash)
        self.assertIn("[CH 0] ● GREEN", dash)
        self.assertIn("Ultrasonic Distance", dash)

        dash_color = render_dashboard(self.box, use_color=True)
        self.assertIn("\033[", dash_color)

    def test_knex_box_visual_convenience_methods(self):
        state = self.box.hardware_state()
        self.assertIsInstance(state, HardwareState)

        dash = self.box.hardware_dashboard()
        self.assertIn("Rover Pilot", dash)

        svg = self.box.hardware_svg()
        self.assertIn("<svg", svg)

        with tempfile.TemporaryDirectory() as tmp_dir:
            file_path = Path(tmp_dir) / "test_box.svg"
            self.box.hardware_svg(file_path)
            self.assertTrue(file_path.exists())
            self.assertGreater(file_path.stat().st_size, 500)

    def test_simulate_timeline_and_dashboard(self):
        timeline = self.box.simulate_timeline()
        self.assertGreater(len(timeline.steps), 3)
        self.assertGreaterEqual(timeline.duration_seconds, 1.0)
        self.assertEqual(timeline.steps[0].action, "Program Start / Initial State")
        self.assertEqual(timeline.steps[0].time_seconds, 0.0)

        # Check terminal dashboard
        dash = timeline.render_dashboard()
        self.assertIn("Hardware Simulation Timeline: Rover Pilot", dash)
        self.assertIn("Total Duration:", dash)
        self.assertIn("Motor A forward 50%", dash)
        self.assertIn("Wait 1.00s finished", dash)

    def test_timeline_html_player(self):
        timeline = self.box.simulate_timeline()
        html_page = timeline.render_html()
        self.assertIn("<!DOCTYPE html>", html_page)
        self.assertIn("Timeline Replay: Rover Pilot", html_page)
        self.assertIn('id="scrubber"', html_page)
        self.assertIn('id="btnPlay"', html_page)
        self.assertIn('id="logList"', html_page)
        self.assertIn("<svg", html_page)

    def test_box_timeline_methods(self):
        dash = self.box.timeline_dashboard()
        self.assertIn("Hardware Simulation Timeline", dash)
        with tempfile.TemporaryDirectory() as tmp_dir:
            file_path = Path(tmp_dir) / "timeline.html"
            timeline = self.box.simulate_timeline()
            file_path.write_text(timeline.render_html(), encoding="utf-8")
            self.assertTrue(file_path.exists())
            self.assertGreater(file_path.stat().st_size, 1000)

    def test_telemetry_decoder_and_replay(self):
        from knexflow_library.visual import TelemetryDecoder, replay_telemetry_to_timeline

        decoder = TelemetryDecoder()

        # 1. Packet 0: Detection
        p0 = bytearray(64)
        p0[0] = 0xFF
        p0[1] = 0x00
        p0[2:5] = bytes([1, 2, 3])  # Sensors 1=distance, 2=colour, 3=button
        p0[9:13] = bytes([16, 16, 16, 16])  # Motors A..D present
        p0[13:15] = bytes([32, 32])  # Outputs 0..1 present
        self.assertTrue(decoder.process_packet(bytes(p0)))
        self.assertEqual(decoder.state.sensors[1]["type"], "distance")
        self.assertEqual(decoder.state.sensors[2]["type"], "colour-light")
        self.assertEqual(decoder.state.sensors[3]["type"], "button")
        self.assertTrue(decoder.state.motors["A"]["present"])
        self.assertTrue(decoder.state.outputs[0]["present"])

        # 2. Packet 1: Outputs
        p1 = bytearray(64)
        p1[0] = 0xFF
        p1[1] = 0x01
        p1[52] = 1  # wire value 1 -> green
        p1[53] = 2  # wire value 2 -> red
        self.assertTrue(decoder.process_packet(bytes(p1)))
        self.assertEqual(decoder.state.outputs[0]["color"], "green")
        self.assertEqual(decoder.state.outputs[1]["color"], "red")

        # 3. Packet 2: Speed, Voltage, Interpreter
        p2 = bytearray(64)
        p2[0] = 0xFF
        p2[1] = 0x02
        p2[2] = 50   # Motor A speed +50
        p2[3] = 256 - 30  # Motor B speed -30 (signed int8)
        p2[15] = 144  # Battery: 144 / 16.0 = 9.0V
        p2[16] = 1    # High power
        p2[17] = 1    # Interpreter Running
        self.assertTrue(decoder.process_packet(bytes(p2)))
        self.assertEqual(decoder.state.motors["A"]["speed"], 50)
        self.assertEqual(decoder.state.motors["B"]["speed"], -30)
        self.assertEqual(decoder.state.battery_voltage, 9.0)
        self.assertEqual(decoder.state.interpreter_state, "Running")

        # 4. Replay to Timeline
        records = [
            (0.1, bytes(p0)),
            (0.5, bytes(p1)),
            (1.0, bytes(p2)),
        ]
        timeline = replay_telemetry_to_timeline(records, title="Live Flight Telemetry")
        self.assertEqual(timeline.name, "Live Flight Telemetry")
        self.assertEqual(len(timeline.steps), 4)  # Initial + 3 packets
        self.assertEqual(timeline.steps[-1].state.motors["A"].speed, 50)
        self.assertEqual(timeline.steps[-1].state.motors["B"].direction, "rev")
        self.assertEqual(timeline.steps[-1].state.battery_level, "9.0V")

        dash = timeline.render_dashboard()
        self.assertIn("Live Flight Telemetry", dash)
        self.assertIn("A:+50%", dash)

        # 5. KnexBox.replay_telemetry
        box_timeline = self.box.replay_telemetry(records)
        self.assertEqual(len(box_timeline.steps), 4)

    def test_diagnostic_report_generation_and_anomalies(self):
        from knexflow_library.visual import analyze_telemetry, generate_diagnostic_report

        # Create diagnostic snapshot dict matching official controller format
        snapshot = {
            "format": "knexflow-controller-diagnostics",
            "version": 1,
            "capturedAt": "2026-11-04T12:00:00Z",
            "connection": {
                "telemetrySource": "WebHID",
                "firmwareVersion": "1.2",
            },
            "controller": {
                "batteryVoltage": 6.8,  # Low voltage anomaly
                "highPower": True,
                "interpreter": {
                    "state": 0,
                    "errorCode": 7,  # Motor error anomaly
                },
                "motors": [
                    {"present": True, "speed": 50, "appliedPower": 0, "error": True},  # Stall error anomaly
                    {"present": True, "speed": 50, "appliedPower": 45, "error": False},
                    {"present": False, "speed": 0, "appliedPower": 0, "error": False},
                    {"present": False, "speed": 0, "appliedPower": 0, "error": False},
                ],
                "sensors": [
                    {"name": "Ultrasonic Distance", "value": 150, "connected": True},
                    {"name": "No Sensor", "value": None, "connected": False},
                ],
                "outputs": [
                    {"value": 1},  # Green
                    {"value": 0},  # Off
                ],
            },
        }

        report = analyze_telemetry(snapshot, title="Motor A Diagnostic Investigation")
        self.assertEqual(report.firmware_version, "1.2")
        self.assertEqual(report.battery_voltage, 6.8)
        self.assertEqual(report.error_code, 7)
        self.assertEqual(report.error_description, "Motor error")
        self.assertEqual(report.outputs[0], "green")
        self.assertEqual(report.outputs[1], "off")

        # Verify anomalies detected
        self.assertGreaterEqual(len(report.anomalies), 3)
        self.assertTrue(any("Low battery" in a for a in report.anomalies))
        self.assertTrue(any("Motor error" in a for a in report.anomalies))
        self.assertTrue(any("Port A flagged stall" in a for a in report.anomalies))

        # Check Markdown format
        md = report.to_markdown()
        self.assertIn("# Motor A Diagnostic Investigation", md)
        self.assertIn("6.80V", md)
        self.assertIn("Motor error", md)
        self.assertIn("Port A | Connected | 50% | 0% | ⚠ ERROR", md)

        # Check Terminal format
        term = report.to_terminal()
        self.assertIn("Motor A Diagnostic Investigation", term)
        self.assertIn("6.80V (High Power)", term)
        self.assertIn("[ERROR: STALL/FAULT]", term)

        # Check HTML format
        html_out = report.to_html()
        self.assertIn("<!DOCTYPE html>", html_out)
        self.assertIn("Motor A Diagnostic Investigation", html_out)
        self.assertIn("Low battery voltage detected", html_out)

        # Convenience method tests on KnexBox
        summary = self.box.diagnostic_summary(snapshot)
        self.assertIn("Diagnostic Summary", summary)

        with tempfile.TemporaryDirectory() as tmp_dir:
            out_file = Path(tmp_dir) / "diag_report.md"
            self.box.generate_diagnostic_report(snapshot, output_path=out_file, format="markdown")
            self.assertTrue(out_file.exists())
            self.assertIn("Port A", out_file.read_text(encoding="utf-8"))

    def test_telemetry_sound_and_keypad_decoding(self):
        from knexflow_library.visual.telemetry_replay import TelemetryDecoder

        decoder = TelemetryDecoder()
        self.assertEqual(len(decoder.state.sensors), 7)
        self.assertIn(7, decoder.state.sensors)
        self.assertEqual(decoder.state.sensors[7]["type"], "none")

        # Packet 0: Subtype 0x00, Port 7 sensor type = 4 (sound) at offset 8
        p0 = bytearray(64)
        p0[0] = 0xFF
        p0[1] = 0x00
        p0[8] = 4
        success = decoder.process_packet(bytes(p0))
        self.assertTrue(success)
        self.assertTrue(decoder.state.sensors[7]["connected"])
        self.assertEqual(decoder.state.sensors[7]["type"], "sound")

        # Packet 1: Subtype 0x01, Port 7 raw ADC (36352) -> 25%, Keypad byte 54 = 0x0B (^ 0x0F = 0x04 -> NAV_UP)
        p1 = bytearray(64)
        p1[0] = 0xFF
        p1[1] = 0x01
        p1[50] = 0x8E
        p1[51] = 0x00  # 0x8E00 = 36352
        p1[54] = 0x0B  # 0x0B ^ 0x0F = 0x04 (NAV_UP)
        p1[55] = 0x01  # Wi-Fi fitted
        success = decoder.process_packet(bytes(p1))
        self.assertTrue(success)

        self.assertEqual(decoder.state.sensors[7]["raw"], 36352)
        self.assertEqual(decoder.state.sensors[7]["value"], 25)
        self.assertEqual(decoder.state.keypad_mask, 0x04)
        self.assertTrue(decoder.state.keypad_buttons["nav_up"])
        self.assertFalse(decoder.state.keypad_buttons["start"])
        self.assertTrue(decoder.state.wifi_fitted)

        # Convert to HardwareState
        hw = decoder.state.to_hardware_state()
        self.assertIn(7, hw.sensors)
        self.assertEqual(hw.sensors[7].sensor_type, "sound")
        self.assertEqual(hw.sensors[7].display_name, "Onboard Microphone")
        self.assertEqual(hw.sensors[7].display_value, "25%")

    def test_beacon_updates_both_triled_outputs_in_state_and_timeline(self):
        box = library.KnexBox("Beacon Visual Test")
        box.beacon("ok").wait(0.2).beacon("alert")

        state = extract_hardware_state(box)
        self.assertEqual(state.outputs[0].color, "red")
        self.assertEqual(state.outputs[1].color, "red")

        timeline = box.simulate_timeline()
        self.assertEqual(timeline.steps[1].state.outputs[0].color, "green")
        self.assertEqual(timeline.steps[1].state.outputs[1].color, "green")
        self.assertIn("Beacon (TriLED 0 & 1) -> green", timeline.steps[1].action)
        self.assertEqual(timeline.steps[-1].state.outputs[0].color, "red")
        self.assertEqual(timeline.steps[-1].state.outputs[1].color, "red")


if __name__ == "__main__":
    unittest.main()

