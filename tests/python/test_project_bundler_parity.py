"""Cross-language parity tests for KnexProject and .knexproj bundles."""

import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(REPO_ROOT / "python"))

from knexflow_library.project import KnexProject, ProjectMetadata, ProjectProgram, ProjectAssets, ProjectArena


class TestProjectBundlerParity(unittest.TestCase):
    def test_project_bundle_creation_and_checksum(self):
        project = KnexProject(
            metadata=ProjectMetadata(
                name="Sorting Conveyor Lab",
                author="Grade 8 Robotics",
                targetSlot=1,
            ),
            program=ProjectProgram(
                editorMode="text",
                kinexbasic="motor A forward 40\nwait 2\nstop A",
            ),
            assets=ProjectAssets(
                lcdFrames=[{"frame": 0, "hex": "aa" * 1024}],
                audioTracks=[{"index": 0, "title": "Chime", "rtttl": "Chime:d=4,o=5,b=120:c,e,g"}],
            ),
            arena=ProjectArena(
                preset="oval",
            ),
        )

        data = project.to_dict()
        self.assertEqual(data["format"], "knexflow-project")
        self.assertEqual(data["version"], 1)
        self.assertEqual(data["metadata"]["name"], "Sorting Conveyor Lab")
        self.assertEqual(len(data["checksum"]), 8)

        # Roundtrip via from_dict
        restored = KnexProject.from_dict(data)
        self.assertEqual(restored.metadata.name, project.metadata.name)
        self.assertEqual(restored.program.kinexbasic, project.program.kinexbasic)
        self.assertEqual(restored.checksum, project.checksum)

    def test_checksum_tamper_detection(self):
        project = KnexProject(
            metadata=ProjectMetadata(name="Original"),
            program=ProjectProgram(kinexbasic="stop all"),
        )
        data = project.to_dict()

        # Tamper without updating checksum
        data["program"]["kinexbasic"] = "motor A forward 100"
        with self.assertRaises(ValueError) as ctx:
            KnexProject.from_dict(data, verify_checksum=True)
        self.assertIn("Checksum mismatch", str(ctx.exception))

    def test_compile_project_bundle(self):
        project = KnexProject(
            metadata=ProjectMetadata(name="Motor Test", targetSlot=2),
            program=ProjectProgram(kinexbasic="motor A forward 50\nwait 1\nstop all"),
        )
        compiled = project.compile()
        self.assertEqual(compiled.name, "Motor Test")
        self.assertTrue(compiled.control_program_length > 0)

    def test_cross_language_parity_with_node(self):
        """Verify that a bundle exported by JS KnexProjectBundler can be loaded by Python KnexProject."""
        js_code = """
        const KnexProjectBundler = require('./js/project-bundler.js');
        const bundle = KnexProjectBundler.createProjectBundle({
            metadata: { name: 'JS Exported Project', author: 'Test Runner', targetSlot: 3 },
            program: { editorMode: 'text', kinexbasic: 'set x = 42\\nmotor B forward 30' },
            assets: {
                lcdFrames: [{ frame: 0, hex: '00'.repeat(1024) }],
                audioTracks: [{ index: 0, title: 'Beep', rtttl: 'Beep:d=4,o=5,b=120:c' }]
            },
            arena: { preset: 'slalom' }
        });
        process.stdout.write(JSON.stringify(bundle));
        """
        proc = subprocess.run(
            ["node", "-e", js_code],
            capture_output=True,
            text=True,
            check=True,
        )
        js_bundle_json = json.loads(proc.stdout)

        # Load in Python
        py_project = KnexProject.from_dict(js_bundle_json, verify_checksum=True)
        self.assertEqual(py_project.metadata.name, "JS Exported Project")
        self.assertEqual(py_project.metadata.targetSlot, 3)
        self.assertIn("set x = 42", py_project.program.kinexbasic)
        self.assertEqual(py_project.checksum, js_bundle_json["checksum"])

        # Re-export from Python and validate back in Node.js
        with tempfile.NamedTemporaryFile("w", suffix=".knexproj", delete=False) as tmp:
            tmp_path = Path(tmp.name)

        try:
            py_project.export_bundle(tmp_path)
            js_verify_code = f"""
            const fs = require('fs');
            const KnexProjectBundler = require('./js/project-bundler.js');
            const content = fs.readFileSync({json.dumps(str(tmp_path))}, 'utf-8');
            const parsed = KnexProjectBundler.parseProjectBundle(content);
            if (parsed.metadata.name !== 'JS Exported Project') process.exit(1);
            if (parsed.checksum !== {json.dumps(py_project.checksum)}) process.exit(2);
            """
            subprocess.run(["node", "-e", js_verify_code], check=True)
        finally:
            tmp_path.unlink(missing_ok=True)


if __name__ == "__main__":
    unittest.main()
