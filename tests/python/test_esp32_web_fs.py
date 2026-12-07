import gzip
import json
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "tools"))

import build_esp32_web_fs as web_fs  # noqa: E402


class TestEsp32WebFs(unittest.TestCase):
    def test_build_and_check_synthetic_tree(self):
        with tempfile.TemporaryDirectory() as tmp:
            tmp_path = Path(tmp)
            src_root = tmp_path / "src"
            out_dir = tmp_path / "fw"

            (src_root / "vendor" / "fonts").mkdir(parents=True)
            (src_root / "js").mkdir(parents=True)
            (src_root / "css").mkdir(parents=True)

            (src_root / "index.html").write_text("<html><body>OK</body></html>", encoding="utf-8")
            (src_root / "favicon.ico").write_bytes(b"\x00\x00\x01\x00")
            (src_root / "css" / "custom.css").write_text("body { color: #fff; }", encoding="utf-8")
            (src_root / "js" / "app.js").write_text("console.log('hi');", encoding="utf-8")
            long_font = src_root / "vendor" / "fonts" / "jetbrains-mono-latin-400-normal.woff2"
            long_font.write_bytes(b"wOF2" + b"\x01\x02\x03" * 20)

            summary = web_fs.build_esp32_web_fs(src_root=src_root, output_dir=out_dir)
            self.assertEqual(summary["file_count"], 5)

            ok, errors = web_fs.check_esp32_web_fs(src_root=src_root, output_dir=out_dir)
            self.assertTrue(ok, f"Expected check to pass, got: {errors}")

            manifest = json.loads((out_dir / "manifest.json").read_text(encoding="utf-8"))
            self.assertEqual(manifest["file_count"], 5)
            routes_by_url = {r["url_path"]: r for r in manifest["routes"]}
            font_url = "/vendor/fonts/jetbrains-mono-latin-400-normal.woff2"
            self.assertIn(font_url, routes_by_url)
            self.assertLessEqual(len(routes_by_url[font_url]["fs_path"]), 10)
            self.assertEqual(routes_by_url[font_url]["mime_type"], "font/woff2")

            # Verify gzip round-trip and deterministic mtime=0
            for route in manifest["routes"]:
                gz_file = out_dir / "data" / route["fs_path"].lstrip("/")
                self.assertTrue(gz_file.is_file())
                decompressed = gzip.decompress(gz_file.read_bytes())
                orig = (src_root / route["url_path"].lstrip("/")).read_bytes()
                self.assertEqual(decompressed, orig)

            header_text = (out_dir / "web_fs_routes.h").read_text(encoding="utf-8")
            self.assertIn("WEB_FS_ROUTE_COUNT = 5", header_text)
            self.assertIn(font_url, header_text)
            self.assertIn("find_web_fs_route", header_text)

            # Verify CRLF vs LF line-ending checkout equivalence (Windows vs Linux CI)
            (src_root / "css" / "custom.css").write_bytes(b"body {\r\n  color: #fff;\r\n}\r\n")
            web_fs.build_esp32_web_fs(src_root=src_root, output_dir=out_dir)
            (src_root / "css" / "custom.css").write_bytes(b"body {\n  color: #fff;\n}\n")
            ok_lf, errors_lf = web_fs.check_esp32_web_fs(src_root=src_root, output_dir=out_dir)
            self.assertTrue(ok_lf, f"Expected LF checkout to match CRLF build, got: {errors_lf}")

            # Actual content modification must still fail check
            (src_root / "css" / "custom.css").write_bytes(b"body {\n  color: #000;\n}\n")
            ok_modified, _ = web_fs.check_esp32_web_fs(src_root=src_root, output_dir=out_dir)
            self.assertFalse(ok_modified)
            web_fs.build_esp32_web_fs(src_root=src_root, output_dir=out_dir)

            # Orphan file triggers check failure, and rebuild prunes it
            orphan = out_dir / "data" / "w" / "999.gz"
            orphan.write_bytes(b"stale")
            ok_after_orphan, _ = web_fs.check_esp32_web_fs(src_root=src_root, output_dir=out_dir)
            self.assertFalse(ok_after_orphan)

            web_fs.build_esp32_web_fs(src_root=src_root, output_dir=out_dir)
            self.assertFalse(orphan.exists())

    def test_repo_esp32_web_fs_is_up_to_date(self):
        ok, errors = web_fs.check_esp32_web_fs(
            src_root=ROOT,
            output_dir=ROOT / "firmware" / "esp32_knex_bridge",
        )
        self.assertTrue(ok, f"Repo ESP32 web FS is out of date: {errors}")

        manifest = json.loads(
            (ROOT / "firmware" / "esp32_knex_bridge" / "manifest.json").read_text(encoding="utf-8")
        )
        self.assertEqual(web_fs.guess_mime_type(Path("click.mp3")), "audio/mpeg")
        self.assertEqual(web_fs.guess_mime_type(Path("click.ogg")), "audio/ogg")
        self.assertEqual(web_fs.guess_mime_type(Path("click.wav")), "audio/wav")
        self.assertEqual(web_fs.guess_mime_type(Path("handopen.cur")), "image/x-icon")
        self.assertGreater(manifest["file_count"], 0)
        self.assertGreaterEqual(manifest["file_count"], 70)
        self.assertLess(manifest["total_gz_bytes"], 1_500_000)
        for route in manifest["routes"]:
            self.assertLessEqual(len(route["fs_path"]), 10)


if __name__ == "__main__":
    unittest.main()
