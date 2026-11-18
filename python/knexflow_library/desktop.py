"""Desktop launcher and window manager for K'NEX Flow.

Provides a standalone desktop application window for K'NEX Flow Web Studio using
pywebview, with graceful fallback to a chromeless browser window (--app mode)
when pywebview is not installed.
"""

from __future__ import annotations

import json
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
CONFIG_FILE = Path.home() / ".knexflow" / "desktop_config.json"


def load_window_geometry() -> tuple[int, int, int | None, int | None]:
    """Load saved window geometry from desktop configuration, or return defaults."""
    try:
        if CONFIG_FILE.exists():
            data = json.loads(CONFIG_FILE.read_text(encoding="utf-8"))
            w = max(DEFAULT_MIN_WIDTH, int(data.get("width", DEFAULT_WIDTH)))
            h = max(DEFAULT_MIN_HEIGHT, int(data.get("height", DEFAULT_HEIGHT)))
            x = data.get("x")
            y = data.get("y")
            return w, h, (int(x) if x is not None else None), (int(y) if y is not None else None)
    except Exception as err:
        logger.debug("Failed to load window geometry: %s", err)
    return DEFAULT_WIDTH, DEFAULT_HEIGHT, None, None


def save_window_geometry(width: int, height: int, x: int | None = None, y: int | None = None) -> None:
    """Save window geometry to desktop configuration file."""
    try:
        CONFIG_FILE.parent.mkdir(parents=True, exist_ok=True)
        data = {
            "width": max(DEFAULT_MIN_WIDTH, int(width)),
            "height": max(DEFAULT_MIN_HEIGHT, int(height)),
        }
        if x is not None:
            data["x"] = int(x)
        if y is not None:
            data["y"] = int(y)
        CONFIG_FILE.write_text(json.dumps(data, indent=2), encoding="utf-8")
    except Exception as err:
        logger.debug("Failed to save window geometry: %s", err)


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
    width: int | None = None,
    height: int | None = None,
    title: str = APP_TITLE,
) -> int:
    """Launch local studio server and run standalone desktop window."""
    saved_w, saved_h, saved_x, saved_y = load_window_geometry()
    actual_w = width if width is not None else saved_w
    actual_h = height if height is not None else saved_h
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

        window_kwargs: dict[str, Any] = {
            "title": title,
            "url": app_url,
            "width": actual_w,
            "height": actual_h,
            "min_size": (DEFAULT_MIN_WIDTH, DEFAULT_MIN_HEIGHT),
        }
        if saved_x is not None and saved_y is not None:
            window_kwargs["x"] = saved_x
            window_kwargs["y"] = saved_y

        window = webview.create_window(**window_kwargs)

        def _on_closed() -> None:
            try:
                curr_w = getattr(window, "width", actual_w)
                curr_h = getattr(window, "height", actual_h)
                curr_x = getattr(window, "x", saved_x)
                curr_y = getattr(window, "y", saved_y)
                save_window_geometry(curr_w, curr_h, curr_x, curr_y)
            except Exception:
                pass

        try:
            if hasattr(window, "events") and hasattr(window.events, "closed"):
                window.events.closed += _on_closed
        except Exception:
            pass

        try:
            webview.start()
        finally:
            _on_closed()
            _shutdown_server()
        return 0

    # Fallback to chromeless app or browser window
    if getattr(sys, "frozen", False):
        print("Launching K'NEX Flow Studio in application browser window...")
    else:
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
