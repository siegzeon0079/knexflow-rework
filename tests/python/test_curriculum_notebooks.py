"""Unit tests for the Interactive Classroom Curriculum & Student Lab Notebooks (Milestone 47)."""

from __future__ import annotations

import contextlib
import io
import json
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
if str(ROOT / "python") not in sys.path:
    sys.path.insert(0, str(ROOT / "python"))

CURRICULUM_DIR = ROOT / "docs" / "curriculum"
NOTEBOOKS_DIR = ROOT / "examples" / "notebooks"

EXPECTED_LABS = [
    "lab_01_differential_drive_kinematics",
    "lab_02_reactive_obstacle_avoidance",
    "lab_03_procedural_audio_synthesis",
    "lab_04_dead_reckoning_odometry",
    "lab_05_ros2_digital_twin",
    "lab_06_industrial_ladder_logic",
]


class CurriculumAndNotebooksTest(unittest.TestCase):
    """Verify curriculum documentation and execute all 5 student lab notebooks."""

    def test_curriculum_markdown_guides_exist_and_contain_safety_checklists(self) -> None:
        readme_path = CURRICULUM_DIR / "README.md"
        self.assertTrue(readme_path.is_file(), f"Missing {readme_path}")
        readme_text = readme_path.read_text(encoding="utf-8")
        self.assertIn("Hardware Safety Rules", readme_text)
        self.assertIn("CP_Start", readme_text)

        for lab_stem in EXPECTED_LABS:
            md_path = CURRICULUM_DIR / f"{lab_stem}.md"
            self.assertTrue(md_path.is_file(), f"Missing curriculum guide: {md_path}")
            content = md_path.read_text(encoding="utf-8")
            self.assertIn("## 1. Learning Objectives", content)
            self.assertIn("## 2. Theoretical Foundation", content)
            self.assertIn("## 3. Hands-On Exercises", content)
            self.assertIn("## 4. Safety & Verification Checklist", content)
            self.assertIn(f"{lab_stem}.ipynb", content)

    def test_all_five_lab_notebooks_have_valid_structure_and_summaries(self) -> None:
        for lab_stem in EXPECTED_LABS:
            nb_path = NOTEBOOKS_DIR / f"{lab_stem}.ipynb"
            self.assertTrue(nb_path.is_file(), f"Missing notebook: {nb_path}")
            nb = json.loads(nb_path.read_text(encoding="utf-8"))

            self.assertEqual(nb.get("nbformat"), 4)
            cells = nb.get("cells", [])
            self.assertGreaterEqual(len(cells), 6, f"{lab_stem} should have at least 6 cells")

            # First cell must be title markdown
            self.assertEqual(cells[0]["cell_type"], "markdown")
            first_src = "".join(cells[0]["source"])
            self.assertTrue(first_src.startswith("# Lab "), f"{lab_stem} missing '# Lab ' title")

            # Last cell must be the structured Final Summary markdown cell
            self.assertEqual(cells[-1]["cell_type"], "markdown")
            summary_src = "".join(cells[-1]["source"])
            self.assertIn("### Q&A", summary_src)
            self.assertIn("### Data Analysis Key Findings", summary_src)
            self.assertIn("### Insights or Next Steps", summary_src)

            # Code cells must have pre-populated outputs
            code_cells = [c for c in cells if c["cell_type"] == "code"]
            self.assertGreaterEqual(len(code_cells), 3)
            for idx, c in enumerate(code_cells):
                self.assertTrue(
                    len(c.get("outputs", [])) > 0,
                    f"{lab_stem} code cell {idx} has no pre-populated outputs",
                )

    def test_execute_all_notebook_code_cells_cleanly(self) -> None:
        for lab_stem in EXPECTED_LABS:
            nb_path = NOTEBOOKS_DIR / f"{lab_stem}.ipynb"
            nb = json.loads(nb_path.read_text(encoding="utf-8"))
            env: dict = {"__name__": "__main__"}

            for cell in nb["cells"]:
                if cell["cell_type"] != "code":
                    continue
                code_str = "".join(cell["source"])
                buf = io.StringIO()
                with contextlib.redirect_stdout(buf):
                    exec(compile(code_str, f"<{lab_stem}:{cell['id']}>", "exec"), env)
                output = buf.getvalue()
                self.assertTrue(
                    len(output.strip()) > 0,
                    f"{lab_stem} cell {cell['id']} produced empty stdout when executed",
                )


if __name__ == "__main__":
    unittest.main()

