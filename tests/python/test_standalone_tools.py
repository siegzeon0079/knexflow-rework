"""Tests for standalone packaging tools, asset synchronization, and build scripts."""

from __future__ import annotations

import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import MagicMock, patch

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "tools"))

from sync_web_assets import check_asset_parity, prune_stale_assets, sync_assets
from build_standalone import generate_entrypoint_if_missing, build_standalone


class TestStandalonePackagingTools(unittest.TestCase):
    def test_asset_parity_is_clean(self) -> None:
        ok, mismatches = check_asset_parity()
        self.assertTrue(ok, f"Web assets desynchronized: {mismatches}")

    def test_sync_assets_dry_run(self) -> None:
        ret = sync_assets(dry_run=True)
        self.assertEqual(ret, 0)

    def test_prune_stale_assets_and_orphan_parity_detection(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            tmp_path = Path(tmp)
            src = tmp_path / "src"
            dst = tmp_path / "dst"
            (src / "js").mkdir(parents=True)
            (dst / "js").mkdir(parents=True)
            (src / "js" / "app.js").write_text("console.log('ok');", encoding="utf-8")
            (dst / "js" / "app.js").write_text("console.log('ok');", encoding="utf-8")
            stale_file = dst / "js" / "removed_module.js"
            stale_file.write_text("console.log('stale');", encoding="utf-8")

            ok, mismatches = check_asset_parity(src_root=src, dst_root=dst)
            self.assertFalse(ok)
            self.assertTrue(any("Orphaned stale asset: js/removed_module.js" in m for m in mismatches))

            pruned = prune_stale_assets(dst, dry_run=False, src_root=src)
            self.assertEqual(pruned, 1)
            self.assertFalse(stale_file.exists())

            ok_after, mismatches_after = check_asset_parity(src_root=src, dst_root=dst)
            self.assertTrue(ok_after, f"Unexpected mismatches after pruning: {mismatches_after}")

    def test_generate_entrypoint(self) -> None:
        entry = generate_entrypoint_if_missing()
        self.assertTrue(entry.exists())
        content = entry.read_text(encoding="utf-8")
        self.assertIn("knexflow_library.__main__", content)
        self.assertIn("app", content)

    @patch("build_standalone.ensure_web_assets_synced")
    @patch("platform.machine", return_value="AMD64")
    @patch("platform.system", return_value="Windows")
    @patch("subprocess.run")
    def test_build_standalone_invokes_pyinstaller(
        self,
        mock_run: MagicMock,
        _mock_system: MagicMock,
        _mock_machine: MagicMock,
        mock_sync: MagicMock,
    ) -> None:
        mock_run.return_value = MagicMock(returncode=0)
        ret = build_standalone(mode="onefile", clean=True)
        self.assertEqual(ret, 0)
        mock_sync.assert_called_once()
        mock_run.assert_called_once()
        cmd = mock_run.call_args[0][0]
        self.assertIn("-m", cmd)
        self.assertIn("PyInstaller", cmd)
        self.assertIn("--onefile", cmd)
        self.assertIn("--clean", cmd)
        self.assertIn("pywinusb.hid", cmd)
        self.assertIn("serial", cmd)

    def test_udev_rules_syntax(self) -> None:
        rules_path = ROOT / "tools" / "99-knexflow.rules"
        self.assertTrue(rules_path.exists())
        content = rules_path.read_text(encoding="utf-8")
        self.assertIn('ATTRS{idVendor}=="2a3a"', content)
        self.assertIn('ATTRS{idProduct}=="03e8"', content)
        self.assertIn('MODE="0666"', content)
        self.assertIn('TAG+="uaccess"', content)

    def test_cli_setup_linux_permissions(self) -> None:
        from knexflow_library.__main__ import main
        import io
        from contextlib import redirect_stdout

        buf = io.StringIO()
        with redirect_stdout(buf):
            code = main(["setup-linux-permissions", "--print"])
        self.assertEqual(code, 0)
        output = buf.getvalue()
        self.assertIn('ATTRS{idVendor}=="2a3a"', output)
        self.assertIn('ATTRS{idProduct}=="03e8"', output)


if __name__ == "__main__":
    unittest.main()
