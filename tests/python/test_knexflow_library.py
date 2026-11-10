import json
import os
import subprocess
import sys
import tempfile
import unittest
from datetime import datetime
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "python"))

import knexflow_library as library


class ProgramLibraryTests(unittest.TestCase):
    def setUp(self):
        self.programs = [
            {
                "name": "Blocks",
                "xml": '<xml><block type="knex_start"></block></xml>',
                "updatedAt": "2026-11-02T00:00:00.000Z",
            },
            {
                "name": "Text draft",
                "xml": "",
                "sourceText": "invalid syntax is preserved",
                "editorMode": "text",
                "updatedAt": "2026-11-02T00:00:00.000Z",
            },
        ]

    def test_create_and_parse_browser_compatible_backup(self):
        backup = library.create_backup(self.programs, "2026-11-02T01:00:00.000Z")
        self.assertEqual(backup["format"], "knexflow-program-library")
        self.assertEqual(backup["version"], 1)
        self.assertEqual(library.parse_backup(backup), self.programs)

    def test_create_text_program_preserves_source_for_browser_backup(self):
        program = library.create_text_program(
            " New Draft ",
            "not yet valid syntax\n",
            "2026-11-02T03:00:00.000Z",
        )
        self.assertEqual(program["name"], "New Draft")
        self.assertEqual(program["sourceText"], "not yet valid syntax\n")
        self.assertEqual(program["xml"], "")
        self.assertEqual(program["editorMode"], "text")
        self.assertEqual(
            library.parse_backup(
                library.create_backup([program], "2026-11-02T04:00:00.000Z")
            ),
            [program],
        )

    def test_create_text_program_validates_name_and_source(self):
        with self.assertRaisesRegex(ValueError, "must not be empty"):
            library.create_text_program("  ", "wait 1")
        with self.assertRaisesRegex(ValueError, "at most 60"):
            library.create_text_program("x" * 61, "wait 1")
        with self.assertRaisesRegex(ValueError, "must be a string"):
            library.create_text_program("Draft", 42)

    def test_default_export_time_is_utc_iso8601(self):
        exported_at = library.create_backup([])["exportedAt"]
        self.assertEqual(datetime.fromisoformat(exported_at.replace("Z", "+00:00")).utcoffset().total_seconds(), 0)

    def test_rejects_bad_version_invalid_records_and_duplicate_names(self):
        with self.assertRaisesRegex(ValueError, "not a supported"):
            library.parse_backup(
                {"format": library.FORMAT, "version": True, "exportedAt": "", "programs": []}
            )
        with self.assertRaisesRegex(ValueError, "no restorable"):
            library.validate_programs(
                [{"name": "Broken", "xml": "", "updatedAt": "now"}]
            )
        with self.assertRaisesRegex(ValueError, "more than one"):
            library.validate_programs([self.programs[0], dict(self.programs[0])])

    def test_duplicate_name_and_program_keep_original_unchanged(self):
        self.assertEqual(
            library.create_duplicate_name("Drive", ["Drive", "Drive copy"]),
            "Drive copy 2",
        )
        original = [dict(program) for program in self.programs]
        duplicated = library.duplicate_program(
            original, "Text draft", "2026-11-02T02:00:00.000Z"
        )
        self.assertEqual(duplicated[-1]["name"], "Text draft copy")
        self.assertEqual(duplicated[-1]["sourceText"], original[1]["sourceText"])
        self.assertEqual(original, self.programs)

    def test_cli_validates_and_summarizes_without_dumping_program_source(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            backup_path = Path(temp_dir) / "library.json"
            backup_path.write_text(
                json.dumps(library.create_backup(self.programs, "now")),
                encoding="utf-8",
            )
            env = dict(os.environ)
            env["KNEXFLOW_DISABLE_PHYSICAL_HID"] = "1"
            env["PYTHONUTF8"] = "1"
            env["PYTHONIOENCODING"] = "utf-8"
            result = subprocess.run(
                [
                    sys.executable,
                    "-m",
                    "knexflow_library",
                    str(backup_path),
                ],
                cwd=Path(__file__).resolve().parents[2] / "python",
                env=env,
                capture_output=True,
                text=True,
                encoding="utf-8",
                errors="replace",
                check=False,
            )
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertIn("Programs: 2", result.stdout)
        self.assertIn("Text draft [text draft]", result.stdout)
        self.assertNotIn("invalid syntax is preserved", result.stdout)


if __name__ == "__main__":
    unittest.main()
