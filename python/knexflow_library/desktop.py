"""Desktop launcher and window manager for K'NEX Flow.

Provides a standalone desktop application window for K'NEX Flow Web Studio using
pywebview, with graceful fallback to a chromeless browser window (--app mode)
when pywebview is not installed.
"""

from __future__ import annotations

import logging
import os
import shutil
import subprocess
import sys
import time
import webbrowser
from pathlib import Path
from typing import Any

from .studio import (
    close_pooled_transport,
    find_document_root,
    start_studio_server,
)

logger = logging.getLogger("knexflow.desktop")

DEFAULT_WIDTH = 1280
DEFAULT_HEIGHT = 800
DEFAULT_MIN_WIDTH = 900
DEFAULT_MIN_HEIGHT = 600
APP_TITLE = "K'NEX Flow Studio"


def is_pywebview_available() -> bool:
    """Return True if pywebview is importable in the current environment."""
    try:
        import webview  # type: ignore # noqa: F401

        return True
    except ImportError:
        return False


def _find_browser_app_executable() -> str | None:
    """Look for Google Chrome or Microsoft Edge executable for chromeless --app mode."""
    candidates: list[str] = []
    if sys.platform == "win32":
        local_app_data = os.environ.get("LOCALAPPDATA", "")
        prog_files = os.environ.get("PROGRAMFILES", "C:\\Program Files")
        prog_files_x86 = os.environ.get("PROGRAMFILES(X86)", "C:\\Program Files (x86)")
        candidates.extend([
            os.path.join(prog_files, "Google\\Chrome\\Application\\chrome.exe"),
            os.path.join(prog_files_x86, "Google\\Chrome\\Application\\chrome.exe"),
            os.path.join(local_app_data, "Google\\Chrome\\Application\\chrome.exe"),
            os.path.join(prog_files, "Microsoft\\Edge\\Application\\msedge.exe"),
            os.path.join(prog_files_x86, "Microsoft\\Edge\\Application\\msedge.exe"),
        ])
    elif sys.platform == "darwin":
        candidates.extend([
            "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
            "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
        ])
    else:
        # Linux / Unix
        for binary in ("google-chrome", "google-chrome-stable", "chromium", "chromium-browser", "microsoft-edge"):
            found = shutil.which(binary)
            if found:
                candidates.append(found)

    for path in candidates:
        if path and Path(path).is_file():
            return path
    return None


def launch_browser_app(url: str) -> bool:
    """Launch url in a chromeless application window if supported, else standard browser."""
    exe = _find_browser_app_executable()
    if exe:
        try:
            cmd = [exe, f"--app={url}"]
            subprocess.Popen(cmd)
            return True
        except Exception as err:
            logger.warning("Failed to launch chromeless browser app with %s: %s", exe, err)

    try:
        webbrowser.open(url)
        return True
    except Exception as err:
        logger.error("Failed to open default browser for %s: %s", url, err)
        return False


def build_app_url(base_url: str, view: str | None = None) -> str:
    """Append perspective view query parameter to base studio URL."""
    clean_url = base_url.rstrip("/") + "/"
    if view and view.strip():
        return f"{clean_url}?view={view.strip().lower()}"
    return clean_url


def launch_desktop(
    host: str = "localhost",
    port: int = 8080,
    view: str | None = None,
    doc_root: Path | str | None = None,
    width: int = DEFAULT_WIDTH,
    height: int = DEFAULT_HEIGHT,
    title: str = APP_TITLE,
) -> int:
    """Launch local studio server and run standalone desktop window."""
    resolved_root = find_document_root(doc_root)
    try:
        server, base_url = start_studio_server(host=host, port=port, doc_root=resolved_root)
    except OSError as err:
        print(f"Failed to start K'NEX Flow Studio backend on {host}:{port}: {err}", file=sys.stderr)
        return 1

    app_url = build_app_url(base_url, view)

    print("=" * 64)
    print("  K'NEX FLOW // STANDALONE DESKTOP WORKSPACE")
    print("=" * 64)
    print(f"  URL:         {app_url}")
    print(f"  Perspective: {view or 'default'}")
    print(f"  Engine:      {'pywebview' if is_pywebview_available() else 'browser-app fallback'}")
    print("=" * 64)

    def _shutdown_server() -> None:
        close_pooled_transport()
        try:
            server.shutdown()
            server.server_close()
        except Exception:
            pass

    if is_pywebview_available():
        import webview  # type: ignore

        window = webview.create_window(
            title=title,
            url=app_url,
            width=width,
            height=height,
            min_size=(DEFAULT_MIN_WIDTH, DEFAULT_MIN_HEIGHT),
        )

        try:
            webview.start()
        finally:
            _shutdown_server()
        return 0

    # Fallback to chromeless app or browser window
    print("Notice: 'pywebview' not installed. Falling back to chromeless browser window.")
    print("Install desktop dependencies with: pip install knexflow[desktop]")
    print("Press Ctrl+C to close studio server.")

    launch_browser_app(app_url)

    try:
        while True:
            time.sleep(0.5)
    except KeyboardInterrupt:
        print("\nStopping desktop studio...")
    finally:
        _shutdown_server()

    return 0
