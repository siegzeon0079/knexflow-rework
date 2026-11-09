"""Cross-language parity tests for LCD Image Editor between JS and Python."""

from __future__ import annotations

import subprocess
import sys
import unittest
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(REPO_ROOT / "python"))

from knexflow_library.image import (
    FRAME_BYTES,
    FRAME_HEIGHT,
    FRAME_WIDTH,
    create_blank_grid,
    decode_bitmap_frame,
    encode_bitmap_frame,
)


class ImageEditorParityTests(unittest.TestCase):
    def test_js_encoded_bytes_match_python_decoding(self) -> None:
        """Assert JavaScript KnexImageEditor encoding decodes identically in Python."""
        node_script = (
            "const KnexImageEditor = require('./js/image-editor.js');\n"
            "const ed = new KnexImageEditor({ preset: 'robot_eyes_neutral' });\n"
            "const hex = ed.toHex();\n"
            "process.stdout.write(hex);\n"
        )
        res = subprocess.run(
            ["node", "-e", node_script],
            cwd=str(REPO_ROOT),
            capture_output=True,
            text=True,
            check=True,
        )
        hex_str = res.stdout.strip()
        self.assertEqual(len(hex_str), FRAME_BYTES * 2)

        raw_bytes = bytes.fromhex(hex_str)
        decoded = decode_bitmap_frame(raw_bytes)

        self.assertEqual(len(decoded), FRAME_HEIGHT)
        self.assertEqual(len(decoded[0]), FRAME_WIDTH)

        # In neutral robot eyes, eye blocks are at (20..55, 14..49) and (72..107, 14..49)
        self.assertEqual(decoded[14][20], 1)
        self.assertEqual(decoded[14][72], 1)
        # Highlight cutout at (26..35, 20..29) should be 0
        self.assertEqual(decoded[20][26], 0)
        self.assertEqual(decoded[20][78], 0)

    def test_python_encoded_bytes_match_js_decoding(self) -> None:
        """Assert Python encode_bitmap_frame decodes identically in JavaScript KnexImageEditor."""
        py_grid = create_blank_grid(0)
        # Place test marks
        py_grid[0][0] = 1
        py_grid[7][0] = 1
        py_grid[8][5] = 1
        py_grid[63][127] = 1

        py_encoded = encode_bitmap_frame(py_grid)
        hex_str = py_encoded.hex()

        node_script = (
            "const KnexImageEditor = require('./js/image-editor.js');\n"
            "const ed = new KnexImageEditor();\n"
            f"ed.loadFromHex('{hex_str}');\n"
            "const p0 = ed.getPixel(0, 0);\n"
            "const p1 = ed.getPixel(0, 7);\n"
            "const p2 = ed.getPixel(5, 8);\n"
            "const p3 = ed.getPixel(127, 63);\n"
            "const p4 = ed.getPixel(1, 1);\n"
            "process.stdout.write([p0, p1, p2, p3, p4].join(','));\n"
        )
        res = subprocess.run(
            ["node", "-e", node_script],
            cwd=str(REPO_ROOT),
            capture_output=True,
            text=True,
            check=True,
        )
        pixels = [int(p) for p in res.stdout.strip().split(",")]
        self.assertEqual(pixels, [1, 1, 1, 1, 0])


if __name__ == "__main__":
    unittest.main()
