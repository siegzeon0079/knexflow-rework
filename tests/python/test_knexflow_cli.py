"""Unit tests for the knexflow CLI subcommands (disasm, sounds, visualize, diagnostics, backup)."""

from __future__ import annotations

import contextlib
import io
import json
import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "python"))

import knexflow_library as library
from knexflow_library.__main__ import main as cli_main


class KnexflowCliTests(unittest.TestCase):
    def setUp(self) -> None:
        self.python_dir = Path(__file__).resolve().parents[2] / "python"
        self.repo_root = Path(__file__).resolve().parents[2]
        self.fixture_pkg = self.repo_root / "tests" / "fixtures" / "compiler" / "wait-1.official.json"

    def _run_cli_subprocess(self, *args: str) -> subprocess.CompletedProcess[str]:
        env = dict(os.environ)
        env["KNEXFLOW_DISABLE_PHYSICAL_HID"] = "1"
        env["PYTHONUTF8"] = "1"
        env["PYTHONIOENCODING"] = "utf-8"
        return subprocess.run(
            [sys.executable, "-m", "knexflow_library", *args],
            cwd=self.python_dir,
            env=env,
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
            check=False,
        )

    def _run_cli(self, *args: str) -> subprocess.CompletedProcess[str]:
        old_val = os.environ.get("KNEXFLOW_DISABLE_PHYSICAL_HID")
        os.environ["KNEXFLOW_DISABLE_PHYSICAL_HID"] = "1"
        out_buf = io.StringIO()
        err_buf = io.StringIO()
        code = 0
        try:
            with contextlib.redirect_stdout(out_buf), contextlib.redirect_stderr(err_buf):
                code = int(cli_main(list(args)))
        except SystemExit as exc:
            code = int(exc.code) if isinstance(exc.code, int) else (0 if exc.code is None else 1)
        finally:
            if old_val is None:
                os.environ.pop("KNEXFLOW_DISABLE_PHYSICAL_HID", None)
            else:
                os.environ["KNEXFLOW_DISABLE_PHYSICAL_HID"] = old_val
        return subprocess.CompletedProcess(
            args=[sys.executable, "-m", "knexflow_library", *args],
            returncode=code,
            stdout=out_buf.getvalue(),
            stderr=err_buf.getvalue(),
        )

    def test_cli_help(self) -> None:
        res = self._run_cli_subprocess("--help")
        self.assertEqual(res.returncode, 0)
        self.assertIn("K'NEX Flow toolkit", res.stdout)
        self.assertIn("studio", res.stdout)
        self.assertIn("compile", res.stdout)
        self.assertIn("disasm", res.stdout)
        self.assertIn("sounds", res.stdout)
        self.assertIn("visualize", res.stdout)
        self.assertIn("diagnostics", res.stdout)
        self.assertIn("backup", res.stdout)
        self.assertIn("upload", res.stdout)

    def test_cli_disasm(self) -> None:
        res = self._run_cli("disasm", str(self.fixture_pkg))
        self.assertEqual(res.returncode, 0, res.stderr)
        self.assertIn("Disassembly: Wait 1 Fixture", res.stdout)
        self.assertIn("THREAD_START", res.stdout)
        self.assertIn("WAIT", res.stdout)
        self.assertIn("STOP_THREAD", res.stdout)

    def test_cli_disasm_to_output_file(self) -> None:
        with tempfile.TemporaryDirectory() as temp_dir:
            out_file = Path(temp_dir) / "disasm.asm"
            res = self._run_cli("disasm", str(self.fixture_pkg), "-o", str(out_file))
            self.assertEqual(res.returncode, 0, res.stderr)
            self.assertTrue(out_file.exists())
            content = out_file.read_text(encoding="utf-8")
            self.assertIn("THREAD_START", content)
            self.assertIn("Offset", content)

    def test_cli_sounds_inspect_and_extract(self) -> None:
        with tempfile.TemporaryDirectory() as temp_dir:
            bundle_path = Path(temp_dir) / "test_bundle.knexsound"
            extract_dir = Path(temp_dir) / "extracted"

            box = library.KnexBox("SoundCliBot")
            box.set_sounds([b"AUDIO_1234", b"AUDIO_5678"])
            box.export_sound_bundle(bundle_path, metadata={"name": "Test Pack", "description": "CLI test"})

            res = self._run_cli("sounds", str(bundle_path), "-x", str(extract_dir))
            self.assertEqual(res.returncode, 0, res.stderr)
            self.assertIn("Sound Bundle:", res.stdout)
            self.assertIn("Test Pack", res.stdout)
            self.assertIn("Assets:       2", res.stdout)
            self.assertIn("Extracted 2 sound payload(s)", res.stdout)

            extracted_files = sorted(list(extract_dir.glob("*.bin")))
            self.assertEqual(len(extracted_files), 2)
            self.assertEqual(extracted_files[0].read_bytes(), b"AUDIO_1234")
            self.assertEqual(extracted_files[1].read_bytes(), b"AUDIO_5678")

    def test_cli_visualize_terminal_and_svg(self) -> None:
        with tempfile.TemporaryDirectory() as temp_dir:
            svg_file = Path(temp_dir) / "diagram.svg"

            # 1. Terminal visualization
            res_term = self._run_cli("visualize", str(self.fixture_pkg), "-f", "terminal")
            self.assertEqual(res_term.returncode, 0, res_term.stderr)
            self.assertIn("K'NEX CONTROL BOX", res_term.stdout)
            self.assertIn("MOTORS (A – D):", res_term.stdout)

            # 2. SVG output
            res_svg = self._run_cli("visualize", str(self.fixture_pkg), "-f", "svg", "-o", str(svg_file))
            self.assertEqual(res_svg.returncode, 0, res_svg.stderr)
            self.assertTrue(svg_file.exists())
            svg_content = svg_file.read_text(encoding="utf-8")
            self.assertIn("<svg", svg_content)
            self.assertIn("K'NEX CONTROL BOX", svg_content)

    def test_cli_diagnostics(self) -> None:
        with tempfile.TemporaryDirectory() as temp_dir:
            telemetry_file = Path(temp_dir) / "telemetry.json"
            report_file = Path(temp_dir) / "report.md"

            telemetry_data = [
                {"time": 0.0, "packet_type": 2, "battery_volts": 7.4, "power_high": 1, "motors": [{"port": "A", "speed": 60, "power": 60}]},
                {"time": 0.5, "packet_type": 2, "battery_volts": 6.8, "power_high": 1, "motors": [{"port": "A", "speed": 60, "power": 0}]},
            ]
            telemetry_file.write_text(json.dumps(telemetry_data), encoding="utf-8")

            # 1. Terminal report
            res_term = self._run_cli("diagnostics", str(telemetry_file), "-f", "terminal")
            self.assertEqual(res_term.returncode, 0, res_term.stderr)
            self.assertIn("Diagnostic Report:", res_term.stdout)
            self.assertIn("MOTORS TELEMETRY:", res_term.stdout)

            # 2. Markdown output with anomaly check
            res_md = self._run_cli("diagnostics", str(telemetry_file), "-f", "markdown", "-o", str(report_file))
            self.assertEqual(res_md.returncode, 0, res_md.stderr)
            self.assertTrue(report_file.exists())
            md_text = report_file.read_text(encoding="utf-8")
            self.assertIn("# Diagnostic Report", md_text)
            self.assertIn("Low battery", md_text)

    def test_cli_backup_subcommand(self) -> None:
        with tempfile.TemporaryDirectory() as temp_dir:
            backup_path = Path(temp_dir) / "library.json"
            backup_data = library.create_backup([
                {"name": "MotorTest", "xml": "<xml></xml>", "updatedAt": "2026-11-04T00:00:00.000Z"}
            ], "2026-11-04T00:00:00.000Z")
            backup_path.write_text(json.dumps(backup_data), encoding="utf-8")

            res = self._run_cli("backup", str(backup_path))
            self.assertEqual(res.returncode, 0, res.stderr)
            self.assertIn("Valid K'NEX Flow library backup", res.stdout)
            self.assertIn("MotorTest [Blockly XML]", res.stdout)

            # Verify only
            res_v = self._run_cli("backup", str(backup_path), "--verify-only")
            self.assertEqual(res_v.returncode, 0, res_v.stderr)
            self.assertIn("Programs: 1", res_v.stdout)
            self.assertNotIn("MotorTest", res_v.stdout)

    def test_cli_probe_subcommand(self) -> None:
        # Help test (status / probe alias)
        res_h = self._run_cli("probe", "--help")
        self.assertEqual(res_h.returncode, 0)
        self.assertIn("--timeout", res_h.stdout)
        self.assertIn("--factory", res_h.stdout)
        self.assertIn("--eeprom", res_h.stdout)

        # status alias test
        res_s = self._run_cli("status", "--help")
        self.assertEqual(res_s.returncode, 0)
        self.assertIn("--timeout", res_s.stdout)
        self.assertIn("--factory", res_s.stdout)
        self.assertIn("--eeprom", res_s.stdout)

        # Passive execution without device returns exit code 1 with clean failure display
        res = self._run_cli("probe", "--timeout", "0.2")
        self.assertEqual(res.returncode, 1)
        self.assertIn("NOT DETECTED", res.stdout)

    def test_cli_ping_subcommand(self) -> None:
        # Help test
        res_h = self._run_cli("ping", "--help")
        self.assertEqual(res_h.returncode, 0)
        self.assertIn("--no-led", res_h.stdout)
        self.assertIn("--no-chime", res_h.stdout)

        # Execution without device returns exit code 1 with helpful advice
        res = self._run_cli("ping", "--timeout", "0.2", "--no-chime")
        self.assertEqual(res.returncode, 1)
        self.assertIn("NO RESPONSE", res.stdout)

    def test_cli_monitor_subcommand(self) -> None:
        res_h = self._run_cli("monitor", "--help")
        self.assertEqual(res_h.returncode, 0)
        self.assertIn("monitor", res_h.stdout)
        self.assertIn("--duration", res_h.stdout)

    def test_cli_tui_subcommand(self) -> None:
        res_h = self._run_cli("tui", "--help")
        self.assertEqual(res_h.returncode, 0)
        self.assertIn("tui", res_h.stdout)
        self.assertIn("--channel", res_h.stdout)
        self.assertIn("--style", res_h.stdout)

        # Dashboard alias
        res_d = self._run_cli("dashboard", "--help")
        self.assertEqual(res_d.returncode, 0)
        self.assertIn("--channel", res_d.stdout)

    def test_cli_drive_record_and_replay_flags(self) -> None:
        res_h = self._run_cli("drive", "--help")
        self.assertEqual(res_h.returncode, 0)
        self.assertIn("--record", res_h.stdout)
        self.assertIn("--replay", res_h.stdout)
        self.assertIn("--upload-slot", res_h.stdout)
        self.assertIn("--speed-factor", res_h.stdout)

    def test_cli_anim_subcommand(self) -> None:
        res_h = self._run_cli("anim", "--help")
        self.assertEqual(res_h.returncode, 0)
        self.assertIn("--preview", res_h.stdout)
        self.assertIn("--fps", res_h.stdout)
        self.assertIn("--upload-slot", res_h.stdout)

        # Image alias
        res_img = self._run_cli("image", "--help")
        self.assertEqual(res_img.returncode, 0)
        self.assertIn("--preview", res_img.stdout)

        # GIF alias
        res_gif = self._run_cli("gif", "--help")
        self.assertEqual(res_gif.returncode, 0)
        self.assertIn("--preview", res_gif.stdout)


    def test_cli_compile_text_script(self) -> None:
        with tempfile.TemporaryDirectory() as temp_dir:
            src_file = Path(temp_dir) / "test.knex"
            out_file = Path(temp_dir) / "test.knexpackage"
            src_file.write_text(
                "motor A forward rotations 2 at 50\nwait 0.5\nstop all\n",
                encoding="utf-8",
            )
            res = self._run_cli("compile", str(src_file), "-o", str(out_file), "-d")
            self.assertEqual(res.returncode, 0, res.stderr)
            self.assertTrue(out_file.exists())
            self.assertIn("Compiled 'test'", res.stdout)
            self.assertIn("MOTOR", res.stdout)
            pkg = json.loads(out_file.read_text(encoding="utf-8"))
            self.assertIn("controlProgram", pkg)
            self.assertGreater(len(pkg["controlProgram"]), 0)

    def test_cli_compile_xml_workspace(self) -> None:
        with tempfile.TemporaryDirectory() as temp_dir:
            src_file = Path(temp_dir) / "workspace.xml"
            out_file = Path(temp_dir) / "out.knexpackage"
            src_file.write_text(
                '<xml xmlns="https://developers.google.com/blockly/xml">'
                '<block type="knex_start"><statement name="DO">'
                '<block type="knex_wait"><field name="TIME">1</field></block>'
                '</statement></block></xml>',
                encoding="utf-8",
            )
            res = self._run_cli("compile", str(src_file), "-o", str(out_file), "--name", "XmlTest")
            self.assertEqual(res.returncode, 0, res.stderr)
            self.assertTrue(out_file.exists())
            self.assertIn("Compiled 'XmlTest'", res.stdout)
            pkg = json.loads(out_file.read_text(encoding="utf-8"))
            self.assertEqual(pkg["name"], "XmlTest")


    def test_cli_studio_subcommand_help(self) -> None:
        res_h = self._run_cli("studio", "--help")
        self.assertEqual(res_h.returncode, 0)
        self.assertIn("studio", res_h.stdout)
        self.assertIn("--port", res_h.stdout)
        self.assertIn("--no-browser", res_h.stdout)

        # Server alias
        res_s = self._run_cli("server", "--help")
        self.assertEqual(res_s.returncode, 0)
        self.assertIn("--port", res_s.stdout)

    def test_cli_profile_subcommand_and_resource_profiler(self) -> None:
        from knexflow_library import KnexBox, profile_program_resources

        box = KnexBox()
        box.set_var("speed", 60)
        with box.procedure("pulse", "spd"):
            box.motor("A", "spd", "forward")
        box.call("pulse", 60)
        prog = box.compile()

        prof = prog.profile_resources()
        self.assertEqual(prof["registersMax"], 16)
        self.assertGreaterEqual(prof["registersUsed"], 2)
        self.assertGreaterEqual(prof["proceduresCount"], 1)
        self.assertGreater(prof["bytecodeBytes"], 136)

        with tempfile.TemporaryDirectory() as temp_dir:
            src_file = Path(temp_dir) / "sample.kbas"
            src_file.write_text(
                "set speed = 50\nmotor A forward speed\nwait 0.5\nstop\n",
                encoding="utf-8",
            )
            res = self._run_cli("profile", str(src_file))
            self.assertEqual(res.returncode, 0, res.stderr)
            self.assertIn("K'NEX Hardware Resource Profile", res.stdout)
            self.assertIn("Registers (RAM):", res.stdout)

            res_json = self._run_cli("profile", str(src_file), "--json")
            self.assertEqual(res_json.returncode, 0, res_json.stderr)
            parsed = json.loads(res_json.stdout)
            self.assertEqual(parsed["registersUsed"], 1)
            self.assertEqual(parsed["threadsUsed"], 1)


if __name__ == "__main__":
    unittest.main()
