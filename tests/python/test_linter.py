"""Unit tests for the KinexBasic Code Auto-Formatter and Semantic Linter."""

from __future__ import annotations

import json
import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "python"))

from knexflow_library.formatter import (
    format_kinexbasic,
    format_line_tokens,
    highlight_kinexbasic,
    lint_kinexbasic,
)


class KinexBasicFormatterTests(unittest.TestCase):
    def test_format_pythonic_blocks(self) -> None:
        raw = "\n".join([
            "when started:",
            "  motor A forward 50",
            "  if distance(1) < 150:",
            "    motors A forward 20 and B reverse 20",
            "  else:",
            "    motor A forward 80",
            "  stop all",
        ])
        expected = "\n".join([
            "when started:",
            "    motor A forward 50",
            "    if distance(1) < 150:",
            "        motors A forward 20 and B reverse 20",
            "    else:",
            "        motor A forward 80",
            "    stop all",
            "",
        ])
        formatted = format_kinexbasic(raw)
        self.assertEqual(formatted, expected)

    def test_format_basic_blocks(self) -> None:
        raw = "\n".join([
            "if button(1) == 1 then",
            "motor A forward 60",
            "else",
            "stop motor A",
            "endif",
        ])
        expected = "\n".join([
            "if button(1) == 1 then",
            "    motor A forward 60",
            "else",
            "    stop motor A",
            "endif",
            "",
        ])
        formatted = format_kinexbasic(raw)
        self.assertEqual(formatted, expected)

    def test_format_operators_and_commas(self) -> None:
        line = "set x=1+2*3,y=4"
        formatted = format_line_tokens(line)
        self.assertEqual(formatted, "set x = 1 + 2 * 3, y = 4")

    def test_preserve_strings_and_comments(self) -> None:
        line = 'print "hello, world! 1+2=3" # do not format this comment: 1+1=2'
        formatted = format_line_tokens(line)
        self.assertIn('"hello, world! 1+2=3"', formatted)
        self.assertIn('# do not format this comment: 1+1=2', formatted)


class KinexBasicHighlighterTests(unittest.TestCase):
    def test_highlights_tokens_correctly(self) -> None:
        src = "when started:\n    motor A forward 50\n    output 0 red\n"
        html = highlight_kinexbasic(src)
        self.assertIn('<span class="token-keyword">when</span>', html)
        self.assertIn('<span class="token-actuator">motor</span>', html)
        self.assertIn('<span class="token-port">A</span>', html)
        self.assertIn('<span class="token-actuator">forward</span>', html)
        self.assertIn('<span class="token-number">50</span>', html)
        self.assertIn('<span class="token-output">output</span>', html)
        self.assertIn('<span class="token-output">red</span>', html)

    def test_escapes_html_and_preserves_strings(self) -> None:
        src = 'print "test <foo> & bar" # comment <tag>'
        html = highlight_kinexbasic(src)
        self.assertIn('&lt;foo&gt; &amp; bar', html)
        self.assertIn('# comment &lt;tag&gt;', html)

    def test_wraps_error_lines(self) -> None:
        src = "motor A forward 50\nmotor E forward 50\nstop all\n"
        html = highlight_kinexbasic(src, error_lines={2})
        lines = html.split("\n")
        self.assertNotIn("token-error-line", lines[0])
        self.assertIn('<span class="token-error-line">', lines[1])
        self.assertIn('<span class="token-actuator">forward</span>', lines[1])
        self.assertNotIn("token-error-line", lines[2])

    def test_trailing_newline_handling(self) -> None:
        self.assertEqual(highlight_kinexbasic(""), "")
        res = highlight_kinexbasic("stop all\n")
        self.assertTrue(res.endswith("\n "))



class KinexBasicLinterTests(unittest.TestCase):
    def test_warns_on_motor_speed_out_of_bounds(self) -> None:
        src = "motor A forward 120"
        diags = lint_kinexbasic(src)
        self.assertTrue(any(d.severity == "warning" and "exceeds standard range" in d.message for d in diags))

    def test_errors_on_invalid_motor_port(self) -> None:
        src = "motor E forward 50"
        diags = lint_kinexbasic(src)
        self.assertTrue(any(d.severity == "error" and "Invalid motor port 'E'" in d.message for d in diags))

    def test_errors_on_invalid_sensor_port(self) -> None:
        src = "set d = distance(7)"
        diags = lint_kinexbasic(src)
        self.assertTrue(any(d.severity == "error" and "invalid port 7" in d.message for d in diags))

    def test_errors_on_invalid_triled_channel(self) -> None:
        src = "output 2 red"
        diags = lint_kinexbasic(src)
        self.assertTrue(any(d.severity == "error" and "channel 2 is out of bounds" in d.message for d in diags))

    def test_errors_on_mixed_colon_and_basic_terminators(self) -> None:
        src = "\n".join([
            "if button(1) == 1:",
            "    motor A forward 50",
            "endif",
        ])
        diags = lint_kinexbasic(src)
        self.assertTrue(any(d.severity == "error" and "Do not mix colon" in d.message for d in diags))

    def test_errors_on_undeclared_procedure_and_arg_mismatch(self) -> None:
        src1 = "call missing_proc(1, 2)"
        diags1 = lint_kinexbasic(src1)
        self.assertTrue(any(d.severity == "error" and "called but not declared" in d.message for d in diags1))

        src2 = "\n".join([
            "def helper(a, b):",
            "    motor A forward a",
            "call helper(50)",
        ])
        diags2 = lint_kinexbasic(src2)
        self.assertTrue(any(d.severity == "error" and "expects 2 arguments, but got 1" in d.message for d in diags2))

    def test_warns_on_high_register_pressure(self) -> None:
        lines = [f"set var_{i} = {i}" for i in range(15)]
        src = "\n".join(lines)
        diags = lint_kinexbasic(src)
        self.assertTrue(any(d.severity == "warning" and "High register allocation pressure" in d.message for d in diags))

    def test_clean_code_has_no_diagnostics(self) -> None:
        src = "\n".join([
            "when started:",
            "    motor A forward 50",
            "    wait 1.0",
            "    stop all",
        ])
        diags = lint_kinexbasic(src)
        self.assertEqual(len(diags), 0)


class KinexBasicCliLintTests(unittest.TestCase):
    def _run_cli(self, *args: str) -> subprocess.CompletedProcess[str]:
        import io
        from contextlib import redirect_stderr, redirect_stdout
        from knexflow_library.__main__ import main

        out_buf = io.StringIO()
        err_buf = io.StringIO()
        with redirect_stdout(out_buf), redirect_stderr(err_buf):
            try:
                code = main(list(args))
            except SystemExit as exc:
                code = int(exc.code) if isinstance(exc.code, int) else 1
        return subprocess.CompletedProcess(
            args=list(args),
            returncode=code,
            stdout=out_buf.getvalue(),
            stderr=err_buf.getvalue(),
        )

    def test_cli_lint_clean_file(self) -> None:
        with tempfile.TemporaryDirectory() as td:
            f = Path(td) / "clean.kbas"
            f.write_text("when started:\n    motor A forward 50\n    stop all\n", encoding="utf-8")
            res = self._run_cli("lint", str(f))
            self.assertEqual(res.returncode, 0, res.stderr)
            self.assertIn("No lint issues found", res.stdout)

    def test_cli_lint_clean_json(self) -> None:
        with tempfile.TemporaryDirectory() as td:
            f = Path(td) / "clean.kbas"
            f.write_text("when started:\n    motor A forward 50\n    stop all\n", encoding="utf-8")
            res = self._run_cli("lint", str(f), "--json")
            self.assertEqual(res.returncode, 0, res.stderr)
            data = json.loads(res.stdout)
            self.assertIsInstance(data, list)
            self.assertEqual(len(data), 0)

    def test_cli_lint_errors_exit_code_1(self) -> None:
        with tempfile.TemporaryDirectory() as td:
            f = Path(td) / "buggy.kbas"
            f.write_text("motor E forward 150\noutput 3 red\n", encoding="utf-8")
            res = self._run_cli("lint", str(f))
            self.assertEqual(res.returncode, 1)
            self.assertIn("[ERROR]", res.stdout)
            self.assertIn("[WARNING]", res.stdout)

    def test_cli_lint_format_flag(self) -> None:
        with tempfile.TemporaryDirectory() as td:
            f = Path(td) / "unformatted.kbas"
            f.write_text("when started:\n  motor A forward 50\n  stop all\n", encoding="utf-8")
            res = self._run_cli("lint", str(f), "--format")
            self.assertEqual(res.returncode, 0, res.stderr)
            self.assertIn("    motor A forward 50", res.stdout)

    def test_cli_lint_format_write_flag(self) -> None:
        with tempfile.TemporaryDirectory() as td:
            f = Path(td) / "unformatted.kbas"
            f.write_text("when started:\n  motor A forward 50\n  stop all\n", encoding="utf-8")
            res = self._run_cli("lint", str(f), "--format", "--write")
            self.assertEqual(res.returncode, 0, res.stderr)
            updated = f.read_text(encoding="utf-8")
            self.assertIn("    motor A forward 50", updated)
            self.assertIn("Formatted ", res.stdout)


if __name__ == "__main__":
    unittest.main()
