"""Tests for K'NEX Flow desktop launcher and window management."""

from __future__ import annotations

import sys
import unittest
from pathlib import Path
from unittest.mock import MagicMock, patch

from knexflow_library.desktop import (
    APP_TITLE,
    DEFAULT_HEIGHT,
    DEFAULT_WIDTH,
    build_app_url,
    is_pywebview_available,
    launch_browser_app,
    launch_desktop,
    load_window_geometry,
    save_window_geometry,
)


class TestDesktopLauncher(unittest.TestCase):
    def test_build_app_url_no_view(self) -> None:
        url = build_app_url("http://localhost:8080")
        self.assertEqual(url, "http://localhost:8080/")

    def test_build_app_url_with_view(self) -> None:
        url = build_app_url("http://localhost:8080/", view="debugging")
        self.assertEqual(url, "http://localhost:8080/?view=debugging")

        url_adv = build_app_url("http://127.0.0.1:9000", view="Advanced")
        self.assertEqual(url_adv, "http://127.0.0.1:9000/?view=advanced")

    def test_is_pywebview_available_when_missing(self) -> None:
        with patch.dict(sys.modules, {"webview": None}):
            # Importing webview will raise ImportError
            self.assertFalse(is_pywebview_available())

    def test_is_pywebview_available_when_present(self) -> None:
        mock_webview = MagicMock()
        with patch.dict(sys.modules, {"webview": mock_webview}):
            self.assertTrue(is_pywebview_available())

    @patch("knexflow_library.desktop._find_browser_app_executable")
    @patch("subprocess.Popen")
    def test_launch_browser_app_with_executable(self, mock_popen: MagicMock, mock_find_exe: MagicMock) -> None:
        mock_find_exe.return_value = "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe"
        success = launch_browser_app("http://localhost:8080/?view=debugging")
        self.assertTrue(success)
        mock_popen.assert_called_once_with([
            "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
            "--app=http://localhost:8080/?view=debugging",
        ])

    @patch("knexflow_library.desktop._find_browser_app_executable")
    @patch("webbrowser.open")
    def test_launch_browser_app_fallback_to_webbrowser(
        self, mock_webbrowser: MagicMock, mock_find_exe: MagicMock
    ) -> None:
        mock_find_exe.return_value = None
        success = launch_browser_app("http://localhost:8080/?view=programming")
        self.assertTrue(success)
        mock_webbrowser.assert_called_once_with("http://localhost:8080/?view=programming")

    @patch("knexflow_library.desktop.CONFIG_FILE")
    def test_window_geometry_persistence(self, mock_config: MagicMock) -> None:
        import tempfile
        with tempfile.TemporaryDirectory() as tmpdir:
            cfg_path = Path(tmpdir) / "desktop_config.json"
            with patch("knexflow_library.desktop.CONFIG_FILE", cfg_path):
                # Initial defaults
                w, h, x, y = load_window_geometry()
                self.assertEqual((w, h, x, y), (DEFAULT_WIDTH, DEFAULT_HEIGHT, None, None))

                # Save geometry
                save_window_geometry(1400, 900, 100, 150)
                w, h, x, y = load_window_geometry()
                self.assertEqual((w, h, x, y), (1400, 900, 100, 150))

    @patch("knexflow_library.desktop.load_window_geometry", return_value=(DEFAULT_WIDTH, DEFAULT_HEIGHT, None, None))
    @patch("knexflow_library.desktop.save_window_geometry")
    @patch("knexflow_library.desktop.start_studio_server")
    @patch("knexflow_library.desktop.is_pywebview_available")
    def test_launch_desktop_with_pywebview(
        self, mock_is_avail: MagicMock, mock_start_server: MagicMock, mock_save_geom: MagicMock, mock_load_geom: MagicMock
    ) -> None:
        mock_server = MagicMock()
        mock_start_server.return_value = (mock_server, "http://localhost:8080/")
        mock_is_avail.return_value = True

        mock_webview = MagicMock()
        with patch.dict(sys.modules, {"webview": mock_webview}):
            res = launch_desktop(host="localhost", port=8080, view="debugging")
            self.assertEqual(res, 0)
            mock_webview.create_window.assert_called_once_with(
                title=APP_TITLE,
                url="http://localhost:8080/?view=debugging",
                width=DEFAULT_WIDTH,
                height=DEFAULT_HEIGHT,
                min_size=(900, 600),
            )
            mock_webview.start.assert_called_once()
            mock_server.shutdown.assert_called_once()
            mock_server.server_close.assert_called_once()

    @patch("knexflow_library.desktop.start_studio_server")
    @patch("knexflow_library.desktop.is_pywebview_available")
    @patch("knexflow_library.desktop.launch_browser_app")
    @patch("time.sleep", side_effect=KeyboardInterrupt)
    def test_launch_desktop_fallback_interrupted(
        self,
        mock_sleep: MagicMock,
        mock_launch_app: MagicMock,
        mock_is_avail: MagicMock,
        mock_start_server: MagicMock,
    ) -> None:
        mock_server = MagicMock()
        mock_start_server.return_value = (mock_server, "http://localhost:8080/")
        mock_is_avail.return_value = False

        res = launch_desktop(host="localhost", port=8080, view="advanced")
        self.assertEqual(res, 0)
        mock_launch_app.assert_called_once_with("http://localhost:8080/?view=advanced")
        mock_server.shutdown.assert_called_once()
        mock_server.server_close.assert_called_once()

    @patch("knexflow_library.desktop.launch_desktop")
    def test_cli_app_subcommand(self, mock_launch: MagicMock) -> None:
        from knexflow_library.__main__ import main

        mock_launch.return_value = 0
        code = main(["app", "-p", "9191", "-v", "debugging"])
        self.assertEqual(code, 0)
        mock_launch.assert_called_once_with(
            host="localhost",
            port=9191,
            view="debugging",
            doc_root=None,
        )

    @patch("knexflow_library.desktop.launch_desktop")
    def test_cli_app_student_flag(self, mock_launch: MagicMock) -> None:
        from knexflow_library.__main__ import main

        mock_launch.return_value = 0
        code = main(["app", "--student"])
        self.assertEqual(code, 0)
        mock_launch.assert_called_once_with(
            host="localhost",
            port=8080,
            view="simplified",
            doc_root=None,
        )

    @patch("knexflow_library.desktop.launch_desktop")
    def test_cli_desktop_alias(self, mock_launch: MagicMock) -> None:
        from knexflow_library.__main__ import main

        mock_launch.return_value = 0
        code = main(["desktop", "8888", "--view", "advanced"])
        self.assertEqual(code, 0)
        mock_launch.assert_called_once_with(
            host="localhost",
            port=8888,
            view="advanced",
            doc_root=None,
        )


if __name__ == "__main__":
    unittest.main()
